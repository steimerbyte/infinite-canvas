'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { cn } from '@/lib/cn';
import { SidebarTabsDropdown } from 'fumadocs-ui/components/sidebar/tabs/dropdown';
import type { LayoutTab } from 'fumadocs-ui/layouts/shared';
import { BookOpen, Code2, Handshake, HeartHandshake, ListChecks, MousePointer2, type LucideIcon } from 'lucide-react';

type DocsSection = {
  title: string;
  description: string;
  href: string;
  prefix: string;
  pages: readonly string[];
  icon: LucideIcon;
};

const tabs: DocsSection[] = [
  { title: 'Overview', description: 'Quick start and features', href: '/docs/overview/quick-start', prefix: '/docs/overview', pages: ['quick-start', 'codex-app-plugin', 'features', 'render', 'docker', 'third-party-prompt-repositories'], icon: BookOpen },
  { title: 'User Manual', description: 'Canvas nodes and shortcuts', href: '/docs/canvas/canvas-node-manual', prefix: '/docs/canvas', pages: ['canvas-node-manual', 'canvas-shortcuts'], icon: MousePointer2 },
  { title: 'Development', description: 'Local development and internals', href: '/docs/development/local-development', prefix: '/docs/development', pages: ['local-development', 'local-server-architecture', 'canvas-mcp', 'canvas-data-structure', 'call-scripts', 'call-script-packages', 'builtin-call-scripts', 'plugin-development'], icon: Code2 },
  { title: 'Progress', description: 'Changes, pending tests, and to-dos', href: '/docs/progress/changelog', prefix: '/docs/progress', pages: ['changelog', 'pending-test', 'todo'], icon: ListChecks },
  { title: 'Business', description: 'Partnerships and open-source license', href: '/docs/business/business', prefix: '/docs/business', pages: ['business', 'license'], icon: Handshake },
  { title: 'Support', description: 'Sponsorship and security', href: '/docs/support/sponsor', prefix: '/docs/support', pages: ['sponsor', 'security'], icon: HeartHandshake },
];

export function DocsSidebarTabs() {
  const options: LayoutTab[] = tabs.map((tab) => {
    const Icon = tab.icon;

    return {
      title: tab.title,
      description: tab.description,
      url: tab.href,
      urls: new Set(tab.pages.map((page) => `${tab.prefix}/${page}`)),
      icon: (
        <span className="flex size-full items-center justify-center rounded-md bg-fd-primary/10 text-fd-primary">
          <Icon className="size-4" />
        </span>
      ),
    };
  });

  return <SidebarTabsDropdown className="md:hidden" options={options} />;
}

export function DocsTopTabs() {
  const pathname = usePathname();

  return (
    <nav aria-label="Documentation sections" className="sticky top-0 z-30 hidden h-12 self-start overflow-x-auto border-b bg-fd-background/95 px-6 pt-3 backdrop-blur [grid-area:main] md:flex xl:px-8">
      <div className="flex flex-row items-end gap-6">
        {tabs.map((tab) => {
          const href = tab.href;
          const prefix = tab.prefix;
          const active = pathname === href || pathname.startsWith(`${prefix}/`);

          return (
            <Link
              key={href}
              href={href}
              className={cn(
                'inline-flex border-b-2 border-transparent pb-1.5 text-sm font-medium text-nowrap text-fd-muted-foreground transition-colors hover:text-fd-accent-foreground',
                active && 'border-fd-primary text-fd-primary',
              )}
            >
              {tab.title}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
