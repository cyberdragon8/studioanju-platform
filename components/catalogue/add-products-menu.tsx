"use client";

import { Menu } from "@base-ui/react/menu";
import { ChevronDown, FileSpreadsheet, Link2, Plus, Scissors } from "lucide-react";
import Link from "next/link";
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";

// The ways to add to the catalogue, behind one main button, each with a line saying when to use it.
const ways = [
  { href: "/catalogue/new", icon: Plus, title: "Add One Product", text: "Type in a single product by hand." },
  { href: "/catalogue/add-from-link", icon: Link2, title: "Add From a Link", text: "Paste a product page from a supplier's site." },
  { href: "/catalogue/import", icon: FileSpreadsheet, title: "Import a Price List", text: "Upload a supplier's CSV of many products." },
  { href: "/catalogue/clipper", icon: Scissors, title: "Install the Web Clipper", text: "Save products from any website as you browse." },
];

export function AddProductsMenu() {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        data-guide="catalogue.add-products"
        className="inline-flex h-10 items-center gap-2 rounded-md bg-primary pr-3 pl-4 text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90 aria-expanded:opacity-90 pointer-coarse:h-11"
      >
        Add Products
        <ChevronDown aria-hidden className="size-4 opacity-80" strokeWidth={1.8} />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" sideOffset={6} className="w-80 rounded-lg p-1.5">
        {ways.map(({ href, icon: Icon, title, text }) => (
          <Menu.LinkItem
            key={href}
            closeOnClick
            render={<Link href={href} />}
            className="flex min-h-12 items-start gap-3 rounded-md px-2.5 py-2 outline-none focus:bg-accent hover:bg-accent pointer-coarse:min-h-14"
          >
            <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-md ring-1 ring-inset ring-foreground/12">
              <Icon aria-hidden className="size-4 text-muted-foreground" strokeWidth={1.7} />
            </span>
            <span className="grid gap-0.5">
              <span className="text-[13.5px] font-medium">{title}</span>
              <span className="text-xs text-muted-foreground">{text}</span>
            </span>
          </Menu.LinkItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
