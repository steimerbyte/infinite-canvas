'use client';
import SearchDialog from '@/components/search';
import { RootProvider } from 'fumadocs-ui/provider/next';
import type { ReactNode } from 'react';

const chineseText = {
  search: 'Search docs',
  searchNoResult: 'No results found',
  searchOpen: 'Open search',
  searchClose: 'Close search',
  toc: 'On this page',
  tocNoHeadings: 'No headings on this page',
  tocInline: 'Page content',
  nextPage: 'Next page',
  previousPage: 'Previous page',
  chooseTheme: 'Choose theme',
  themeToggle: 'Toggle theme',
  themeLight: 'Light',
  themeDark: 'Dark',
  themeSystem: 'System',
  codeBlockCopy: 'Copy code',
  codeBlockCopied: 'Copied',
  menuToggle: 'Toggle menu',
  pageActionsCopyMarkdown: 'Copy Markdown',
  pageActionsOpen: 'Open',
  pageActionsOpenGitHub: 'Open in GitHub',
  pageActionsViewMarkdown: 'View Markdown',
  sidebarOpen: 'Open sidebar',
  sidebarCollapse: 'Collapse sidebar',
  notFoundTitle: 'Page not found',
  notFoundDescription: 'The page you visited does not exist.',
  notFoundLink: 'Back to home',
  lastUpdate: 'Last updated',
  editOnGithub: 'Edit on GitHub',
  accordionCopyAnchor: 'Copy link',
  headingCopyAnchor: 'Copy link',
  bannerClose: 'Close notification',
  pageActionsOpenScira: 'Open in Scira',
  pageActionsOpenChatGPT: 'Open in ChatGPT',
  pageActionsOpenClaude: 'Open in Claude',
  pageActionsOpenCursor: 'Open in Cursor',
  pageActionsOpenInLLMPrompt: 'Read {url}; I want to ask questions about its content.',
  typeTableProp: 'Prop',
  typeTableType: 'Type',
  typeTableDefault: 'Default',
  typeTableParameters: 'Parameters',
  typeTableReturns: 'Returns',
};

export function Provider({ children }: { children: ReactNode }) {
  return <RootProvider i18n={{ translations: chineseText }} search={{ SearchDialog }}>{children}</RootProvider>;
}
