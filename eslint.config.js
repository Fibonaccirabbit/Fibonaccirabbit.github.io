import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import tseslint from 'typescript-eslint'

// Findings that were already in the template when linting started to run again. The rules stay on for
// every other file; remove a path here once it has been cleaned up.
const legacy = {
  hooks: ['AccomplishmentsTerminal', 'Experience', 'GuideLanding', 'ProjectCard', 'Projects', 'PublicationsTerminal', 'about/HeroSection', 'about/NewsCard', 'about/NewsTimeline',
    'sections/BioSection', 'sections/ContactSection', 'sections/JourneySection', 'sections/SelectedPublicationsSection', 'sections/SkillsSection', 'sections/TalksSection', 'sections/TeachingSection',
  ].map(name => `src/components/${name}.tsx`),
  misc: ['mcp-server/src/index.ts', 'plugins/vite-plugin-content-images.ts', 'src/components/DynamicIcon.tsx', 'src/components/Projects.tsx', 'src/components/about/NewsTimeline.tsx',
    'src/templates/context.tsx', 'src/templates/index.ts', 'src/utils/asset.ts'],
}

export default tseslint.config(
  { ignores: ['dist', '**/node_modules'] },
  {
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    files: ['**/*.{ts,tsx}'],
    languageOptions: {
      ecmaVersion: 2020,
      globals: globals.browser,
    },
    plugins: {
      'react-hooks': reactHooks,
      'react-refresh': reactRefresh,
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
      'react-refresh/only-export-components': [
        'warn',
        { allowConstantExport: true },
      ],
    },
  },
  { files: legacy.hooks, rules: { 'react-hooks/rules-of-hooks': 'off', 'react-hooks/exhaustive-deps': 'off' } },
  {
    files: legacy.misc,
    rules: {
      '@typescript-eslint/no-explicit-any': 'off', '@typescript-eslint/no-unused-vars': 'off', 'no-inner-declarations': 'off',
      'no-misleading-character-class': 'off', 'no-extra-semi': 'off', 'react-refresh/only-export-components': 'off',
    },
  },
)
