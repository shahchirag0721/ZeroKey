import { Building2, LayoutDashboard } from 'lucide-react';

/** Navigation identity is fixed; active state only controls highlighting. */
export const ORGANIZATION_HOME_PAGES = {
  dashboard: {
    label: 'Dashboard',
    href: '/dashboard/organization?tab=dashboard',
    icon: LayoutDashboard,
    tabs: ['dashboard', 'org-creation'],
    description: 'Your organization’s activity, priorities and next steps.',
  },
  overview: {
    label: 'Overview',
    href: '/dashboard/organization?tab=overview',
    icon: Building2,
    tabs: ['overview'],
    description: 'The people, teams and shared spaces behind your organization.',
  },
} as const;

export type OrganizationHomePage = keyof typeof ORGANIZATION_HOME_PAGES;
