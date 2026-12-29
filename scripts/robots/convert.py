"""Turn a robot description (MJCF/URDF readable by MuJoCo) into a small web model.

  python convert.py <model.xml> <out-name> --faces 90000 [--skip-color r,g,b] [--freeze regex=angle ...]

Every moving link becomes one node that keeps its original frame; joints go to <out-name>.json.
Parts nobody can see from outside are dropped, the rest is decimated, and shading normals are
copied from the original surface. gltfpack then compresses the result.
Needs: mujoco numpy scipy trimesh embreex pymeshlab, plus npx.
"""
import argparse, json, re, struct, subprocess, sys, tempfile, os
import numpy as np, mujoco, pymeshlab, trimesh
from scipy.spatial import cKDTree

ap = argparse.ArgumentParser()
ap.add_argument('model'); ap.add_argument('out'); ap.add_argument('--faces', type=int, default=90000)
ap.add_argument('--skip-color', default=''); ap.add_argument('--freeze', nargs='*', default=[]); ap.add_argument('--crease', type=float, default=38)
ap.add_argument('--repaint', default='', help='link:r,g,b=r,g,b;... gives a colour of one link another paint, e.g. to blend in lettering')
ap.add_argument('--skip-part', default='', help='link:r,g,b;... removes that colour from one link only (lettering)')
a = ap.parse_args()
m = mujoco.MjModel.from_xml_path(a.model); d = mujoco.MjData(m)
name = lambda t, i: mujoco.mj_id2name(m, t, i) or f'{t}_{i}'
frozen = {}
for f in a.freeze:
    rx, v = f.rsplit('=', 1)
    for j in range(m.njnt):
        if re.fullmatch(rx, name(mujoco.mjtObj.mjOBJ_JOINT, j)): frozen[j] = float(v)
d.qpos[:] = m.qpos0
for j, v in frozen.items(): d.qpos[m.jnt_qposadr[j]] = np.clip(v, *m.jnt_range[j])
mujoco.mj_forward(m, d)
R = d.xmat.reshape(-1, 3, 3); P = d.xpos
moving = {}
for j in range(m.njnt):
    if j not in frozen: moving.setdefault(int(m.jnt_bodyid[j]), []).append(j)
def link(b):
    while b not in moving and m.body_parentid[b] != 0: b = int(m.body_parentid[b])
    return b
links = [b for b in range(1, m.nbody) if link(b) == b]
skip = [np.array([float(x) for x in s.split(',')]) for s in a.skip_color.split(';') if s]
parts = {b: {} for b in links}; total = 0
for g in range(m.ngeom):
    if m.geom_type[g] != mujoco.mjtGeom.mjGEOM_MESH or m.geom_group[g] > 2: continue
    rgba = m.mat_rgba[m.geom_matid[g]] if m.geom_matid[g] >= 0 else m.geom_rgba[g]
    if any(np.abs(rgba[:3] - s).max() < .02 for s in skip): continue
    if any(name(mujoco.mjtObj.mjOBJ_BODY, int(m.geom_bodyid[g])) == q.split(':')[0] and np.abs(rgba[:3] - np.array([float(x) for x in q.split(':')[1].split(',')])).max() < .02 for q in a.skip_part.split(';') if q): continue
    for q in a.repaint.split(';'):
        if q and name(mujoco.mjtObj.mjOBJ_BODY, int(m.geom_bodyid[g])) == q.split(':')[0]:
            old, new = [np.array([float(x) for x in c.split(',')]) for c in q.split(':')[1].split('=')]
            if np.abs(rgba[:3] - old).max() < .02: rgba = np.array([*new, 1.])
    k = m.geom_dataid[g]; va, vn, fa, fn = m.mesh_vertadr[k], m.mesh_vertnum[k], m.mesh_faceadr[k], m.mesh_facenum[k]
    v = m.mesh_vert[va:va+vn] @ d.geom_xmat[g].reshape(3, 3).T + d.geom_xpos[g]; b = link(int(m.geom_bodyid[g]))
    v = (v - P[b]) @ R[b]; f = m.mesh_face[fa:fa+fn]; t = v[f] - v.mean(0)
    if np.einsum('ij,ij->i', t[:, 0], np.cross(t[:, 1], t[:, 2])).sum() < 0: f = f[:, ::-1]  # inside-out part
    parts[b].setdefault(tuple(np.round(rgba[:3], 3)), []).append((v, f)); total += fn

def weld(chunks):
    V = np.concatenate([c[0] for c in chunks]); off = np.cumsum([0] + [len(c[0]) for c in chunks[:-1]])
    F = np.concatenate([c[1] + o for c, o in zip(chunks, off)])
    _, first, inv = np.unique(np.round(V / 5e-5).astype(np.int64), axis=0, return_index=True, return_inverse=True)
    V, F = V[first], inv.reshape(-1)[F]
    return V, F[(F[:, 0] != F[:, 1]) & (F[:, 1] != F[:, 2]) & (F[:, 0] != F[:, 2])]
def corner_normals(V, F, deg):
    n = np.cross(V[F[:, 1]] - V[F[:, 0]], V[F[:, 2]] - V[F[:, 0]]); area = np.linalg.norm(n, axis=1); u = n / np.maximum(area, 1e-14)[:, None]
    corners = F.reshape(-1); face = np.repeat(np.arange(len(F)), 3); order = np.argsort(corners, kind='stable')
    start = np.searchsorted(corners[order], np.arange(len(V) + 1)); N = np.zeros((len(corners), 3)); cos = np.cos(np.radians(deg))
    for i in range(len(V)):
        c = order[start[i]:start[i+1]]; f = face[c]
        if len(f): N[c] = ((u[f] @ u[f].T > cos)[:, :, None] * n[f][None]).sum(1)
    return N / np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-14), u, area
rng = np.random.default_rng(1); sph = rng.normal(size=(28, 3)); sph /= np.linalg.norm(sph, axis=1, keepdims=True)
def visible(V, F, blocker):
    """Keep every connected part that can be seen from outside; long CAD slivers make per-face tests unsafe."""
    part = trimesh.graph.connected_component_labels(trimesh.graph.face_adjacency(F), node_count=len(F)); n_part = part.max() + 1
    t = V[F]; n = np.cross(t[:, 1]-t[:, 0], t[:, 2]-t[:, 0]); area = np.linalg.norm(n, axis=1); n /= np.maximum(area, 1e-14)[:, None]
    # Area-weighted sample points, at least a few per part.
    k = np.concatenate([rng.choice(len(F), 40000, p=area / area.sum()), np.arange(len(F))]); w = rng.dirichlet([1, 1, 1], len(k)); c = (t[k] * w[:, :, None]).sum(1); seen = np.zeros(len(k), bool)
    for d0 in sph:
        q = np.where(~seen)[0]; q = q[n[k[q]] @ d0 > .1]
        if len(q): seen[q] = ~blocker.intersects_any(c[q] + n[k[q]] * 2e-4, np.repeat(d0[None], len(q), 0))
    wt = area[k]; share = np.bincount(part[k], wt * seen, n_part) / np.maximum(np.bincount(part[k], wt, n_part), 1e-20)
    return (share > .04)[part]
def reduce(V, F, want):
    N0, _, area = corner_normals(V, F, a.crease)
    # Parts that are already coarse (tubes, plates) are kept: decimation would only destroy them.
    comp = trimesh.graph.connected_component_labels(trimesh.graph.face_adjacency(F), node_count=len(F)); mean = np.bincount(comp, area) / np.bincount(comp); coarse = (mean > 2 * area.sum() / want)[comp]
    kept_v, kept_f = V, F[coarse]; G = F[~coarse]; want = max(60, want - len(kept_f))
    ms = pymeshlab.MeshSet(); ms.add_mesh(pymeshlab.Mesh(V, G if len(G) else F))
    if len(G) > want: ms.meshing_decimation_quadric_edge_collapse(targetfacenum=want, qualitythr=.4, preserveboundary=True, boundaryweight=2., preservenormal=True, optimalplacement=True, planarquadric=True, planarweight=.002)
    v, f = ms.current_mesh().vertex_matrix(), ms.current_mesh().face_matrix()
    if len(kept_f): f = np.concatenate([f, kept_f + len(v)]) if len(G) else kept_f + len(v); v = np.concatenate([v, kept_v])
    t = v[f]; n = np.cross(t[:, 1]-t[:, 0], t[:, 2]-t[:, 0]); l = np.linalg.norm(n, axis=1); f, n = f[l > 1e-12], (n / np.maximum(l, 1e-14)[:, None])[l > 1e-12]
    # Sample the original surface with its smooth normals; look each new corner up by position and facing.
    k = rng.choice(len(F), 260000, p=area / area.sum()); w = rng.dirichlet([1, 1, 1], len(k)); sp = (V[F[k]] * w[:, :, None]).sum(1); sn = (N0.reshape(-1, 3, 3)[k] * w[:, :, None]).sum(1); sn /= np.maximum(np.linalg.norm(sn, axis=1, keepdims=True), 1e-14)
    s = .02; tree = cKDTree(np.concatenate([sp, sn * s], 1)); corners = f.reshape(-1); fn = np.repeat(n, 3, 0)
    pull = v[corners] * .94 + np.repeat(v[f].mean(1), 3, 0) * .06  # stay on this face's side of an edge
    _, h = tree.query(np.concatenate([pull, fn * s], 1), k=4); N = sn[h].mean(1); N /= np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-14); bad = (N * fn).sum(1) < .6; N[bad] = fn[bad]
    key = np.concatenate([corners[:, None], np.round(N * 60)], 1).astype(np.int64); _, first, inv = np.unique(key, axis=0, return_index=True, return_inverse=True)
    return v[corners[first]], N[first], inv.reshape(-1, 3)

blob = bytearray(); gl = dict(asset={'version': '2.0'}, scene=0, scenes=[{'nodes': []}], nodes=[], meshes=[], materials=[], accessors=[], bufferViews=[], buffers=[])
def acc(x, ctype, kind, target):
    while len(blob) % 4: blob.append(0)
    gl['bufferViews'].append(dict(buffer=0, byteOffset=len(blob), byteLength=x.nbytes, target=target)); blob.extend(x.tobytes())
    e = dict(bufferView=len(gl['bufferViews'])-1, componentType=ctype, count=len(x) if kind != 'SCALAR' else x.size, type=kind)
    if kind == 'VEC3' and target == 34962: e.update(min=x.min(0).tolist(), max=x.max(0).tolist())
    gl['accessors'].append(e); return len(gl['accessors'])-1
mats = {}; joints = []; kept = 0; index = {b: i for i, b in enumerate(links)}
shapes = {}
for b in links:
    w = {rgb: weld(c) for rgb, c in parts[b].items()}
    if not w: continue
    off = np.cumsum([0] + [len(x[0]) for x in w.values()]); ray = trimesh.ray.ray_pyembree.RayMeshIntersector(trimesh.Trimesh(np.concatenate([x[0] for x in w.values()]), np.concatenate([x[1] + o for x, o in zip(w.values(), off)]), process=False))
    for rgb, (V, F) in w.items():
        F = F[visible(V, F, ray)]
        if len(F) < 4: continue
        t = V[F]; shapes[b, rgb] = (V, F, .5 * np.linalg.norm(np.cross(t[:, 1]-t[:, 0], t[:, 2]-t[:, 0]), axis=1).sum())
# Share the budget between surface area and original detail.
A = sum(x[2] for x in shapes.values()); D = sum(len(x[1]) for x in shapes.values())
for b in links:
    prims = []
    for rgb in parts[b]:
        if (b, rgb) not in shapes: continue
        V, F, area = shapes[b, rgb]; V, N, F = reduce(V, F, max(200, int(a.faces * (.5 * area / A + .5 * len(F) / D)))); kept += len(F)
        if rgb not in mats:
            mats[rgb] = len(mats); gl['materials'].append(dict(name='c_' + '_'.join(f'{int(x*255):02x}' for x in rgb), pbrMetallicRoughness=dict(baseColorFactor=[*[float(x) for x in rgb], 1], metallicFactor=0, roughnessFactor=.5)))
        prims.append(dict(attributes=dict(POSITION=acc(V.astype(np.float32), 5126, 'VEC3', 34962), NORMAL=acc(N.astype(np.float32), 5126, 'VEC3', 34962)), indices=acc(F.astype(np.uint32), 5125, 'SCALAR', 34963), material=mats[rgb]))
    node = dict(name=name(mujoco.mjtObj.mjOBJ_BODY, b)); par = int(m.body_parentid[b]); par = link(par) if par else 0
    if prims: gl['meshes'].append(dict(primitives=prims)); node['mesh'] = len(gl['meshes'])-1
    if par:
        node['translation'] = ((P[b] - P[par]) @ R[par]).tolist(); q = np.zeros(4); mujoco.mju_mat2Quat(q, (R[par].T @ R[b]).reshape(-1)); node['rotation'] = [*q[1:].tolist(), float(q[0])]
        gl['nodes'][index[par]].setdefault('children', []).append(index[b])
    else: gl['scenes'][0]['nodes'].append(index[b])
    gl['nodes'].append(node)
    for j in moving.get(b, []):
        if m.jnt_type[j] in (2, 3): joints.append(dict(name=name(mujoco.mjtObj.mjOBJ_JOINT, j), link=node['name'], slide=bool(m.jnt_type[j] == 2), axis=m.jnt_axis[j].round(5).tolist(), range=m.jnt_range[j].round(4).tolist() if m.jnt_limited[j] else None))
while len(blob) % 4: blob.append(0)
gl['buffers'] = [dict(byteLength=len(blob))]; js = json.dumps(gl).encode(); js += b' ' * (-len(js) % 4)
raw = tempfile.mktemp(suffix='.glb')
with open(raw, 'wb') as f: f.write(struct.pack('<III', 0x46546C67, 2, 28 + len(js) + len(blob)) + struct.pack('<II', len(js), 0x4E4F534A) + js + struct.pack('<II', len(blob), 0x004E4942) + blob)
subprocess.run(['npx', '-y', 'gltfpack@1.3.0', '-i', raw, '-o', a.out + '.glb', '-kn', '-km', '-cc', '-vp', '14', '-vn', '10'], check=True, stdout=subprocess.DEVNULL); os.remove(raw)
json.dump(joints, open(a.out + '.json', 'w'), separators=(',', ':'))
print(f'{a.out}: {total} -> {D} visible -> {kept} faces, {len(links)} links, {len(joints)} joints, {os.path.getsize(a.out + ".glb")/1e3:.0f} KB')
