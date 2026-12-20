"use client";

import { AtSign, Building2, Calculator, FilePenLine, LayoutTemplate, MessageSquareText, Palette, TrendingUp, Truck, type LucideIcon } from "lucide-react";
import { usePathname } from "next/navigation";
import { SectionTabs } from "@/components/section/section-tabs";
import { settingsSections, type SettingsSectionKey } from "@/lib/settings/sections";
import { currentByPath } from "@/lib/section/tabs";

const icons: Record<SettingsSectionKey, LucideIcon> = { team: Building2, templates: LayoutTemplate, branding: Palette, proposals: FilePenLine, email: AtSign, suppliers: Truck, accounting: Calculator, assistant: MessageSquareText, trends: TrendingUp };

/**
 * The sections of the studio's settings as one tab bar above each settings page. Only the sections this person may
 * change are listed. A person's own pages, such as Security, are not studio settings, so the bar is not shown there.
 */
export function SettingsNav({ allowed }: { allowed: SettingsSectionKey[] }) {
  const pathname = usePathname();
  const sections = settingsSections.filter((s) => allowed.includes(s.key));
  if (!sections.length || !currentByPath(pathname, sections.map((s) => s.href))) return null;
  return (
    <SectionTabs
      label="Settings"
      // The first tab sits flush with the page content, so its underline starts at the content's left edge.
      className="-mt-2 mb-8 [&_ul>li:first-child>a]:pl-0 [&_ul>li:first-child>a]:after:left-0"
      items={sections.map((s) => {
        const Icon = icons[s.key];
        return { key: s.key, label: s.label, href: s.href, page: true, icon: <Icon /> };
      })}
    />
  );
}
