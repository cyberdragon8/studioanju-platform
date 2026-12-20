"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { FormProvider, useForm } from "react-hook-form";
import { toast } from "sonner";
import { createCollection, deleteCollection } from "@/app/(app)/catalogue/favourite-actions";
import { applyServerErrors, FormError, genericFailure, TextField } from "@/components/form/field";
import { Button } from "@/components/ui/button";
import { CataloguePicture } from "@/components/catalogue/catalogue-picture";
import { ConfirmInline } from "@/components/ui/confirm-inline";
import type { ShownPicture } from "@/lib/catalogue/picture-src";
import { collectionSchema, type CollectionInput } from "@/lib/validation/sourcing";
import { CollectionPicker, FavouriteButton } from "./favourite-button";

export type FavouriteCard = { id: string; name: string; image: ShownPicture | string | null; detail: string; size: string | null; price: string | null; discontinued: boolean; collectionIds: string[] };

const chip = "inline-flex h-10 items-center gap-2 rounded-md px-4 text-sm font-medium ring-1 ring-inset ring-foreground/15 transition-colors hover:ring-foreground/35 aria-[current]:bg-foreground aria-[current]:text-background aria-[current]:ring-foreground pointer-coarse:h-11";

function NewCollection({ onDone }: { onDone: () => void }) {
  const router = useRouter();
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<CollectionInput>({ resolver: zodResolver(collectionSchema), mode: "onTouched", defaultValues: { name: "" } });
  const onSubmit = form.handleSubmit(async (values) => {
    setFormError(null);
    const result = await createCollection(values).catch(() => null);
    if (!result) return setFormError(genericFailure);
    if (!result.ok) return "fieldErrors" in result ? applyServerErrors<CollectionInput>(form.setError, result.fieldErrors) : setFormError(result.formError);
    toast.success("Collection added");
    router.push(`/catalogue/favourites?collection=${result.id}`);
    router.refresh();
    onDone();
  });
  return (
    <FormProvider {...form}>
      <form onSubmit={onSubmit} noValidate aria-label="New collection" className="grid max-w-md gap-3 rounded-2xl bg-card p-5 ring-1 ring-foreground/[0.08]">
        <TextField<CollectionInput> name="name" label="Collection Name" maxLength={60} placeholder="For example, Go-To Sofas" autoComplete="off" autoFocus />
        <FormError message={formError} />
        <div className="flex flex-wrap items-center gap-4">
          <Button type="submit" disabled={form.formState.isSubmitting} className="pointer-coarse:h-11">
            {form.formState.isSubmitting ? "Adding" : "Add Collection"}
          </Button>
          <button type="button" className="inline-flex min-h-11 items-center text-sm underline underline-offset-4" onClick={onDone}>
            Cancel
          </button>
        </div>
      </form>
    </FormProvider>
  );
}

/** The studio's starred products, with named collections to group them. */
export function FavouritesBoard({ cards, collections, current }: { cards: FavouriteCard[]; collections: { id: string; name: string; products: number }[]; current: { id: string; name: string } | null }) {
  const router = useRouter();
  const [adding, setAdding] = useState(false);

  return (
    <>
      <nav aria-label="Collections" className="rise">
        <ul className="flex flex-wrap gap-2">
          <li>
            <Link href="/catalogue/favourites" aria-current={current ? undefined : "page"} className={chip}>
              All Favourites
            </Link>
          </li>
          {collections.map((c) => (
            <li key={c.id}>
              <Link href={`/catalogue/favourites?collection=${c.id}`} aria-current={current?.id === c.id ? "page" : undefined} className={chip}>
                {c.name}
                <span className="font-normal opacity-70">{c.products}</span>
              </Link>
            </li>
          ))}
          {adding ? null : (
            <li>
              <Button type="button" variant="outline" className="pointer-coarse:h-11" onClick={() => setAdding(true)}>
                New Collection
              </Button>
            </li>
          )}
        </ul>
      </nav>
      {adding ? (
        <div className="mt-5">
          <NewCollection onDone={() => setAdding(false)} />
        </div>
      ) : null}

      {current ? (
        <div className="mt-5">
          <ConfirmInline
            label={`Delete ${current.name}`}
            confirmLabel="Confirm Delete"
            message={`The ${current.name} collection is deleted. Its products stay in Favourites.`}
            triggerClassName="text-muted-foreground"
            onConfirm={async () => {
              const result = await deleteCollection(current.id).catch(() => null);
              if (!result?.ok) return void toast.error(result?.formError ?? genericFailure);
              toast.success("Collection deleted");
              router.push("/catalogue/favourites");
              router.refresh();
            }}
          />
        </div>
      ) : null}

      {cards.length ? (
        <ul aria-label={current ? `${current.name} products` : "Favourite products"} className="mt-8 grid grid-cols-2 gap-x-4 gap-y-10 sm:gap-x-6 md:grid-cols-3 lg:grid-cols-4">
          {cards.map((p, index) => (
            <li key={p.id} className="relative flex flex-col">
              <Link href={`/catalogue/${p.id}`} className="group flex flex-col rounded-2xl outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
                <span className="block overflow-hidden rounded-2xl bg-white shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06]">
                  {p.image ? (
                    <CataloguePicture picture={p.image} alt="" priority={index < 4} className="aspect-square w-full object-contain p-4" />
                  ) : (
                    <span className="flex aspect-square w-full items-center justify-center bg-muted text-sm text-muted-foreground">No image</span>
                  )}
                </span>
                <span className="mt-3 line-clamp-2 text-[15px] font-medium leading-[1.3] group-hover:underline group-hover:underline-offset-4">{p.name}</span>
                <span className="mt-1 block truncate text-[13px] text-muted-foreground">{p.detail}</span>
                {p.size ? <span className="mt-0.5 block truncate text-[13px] text-muted-foreground">{p.size}</span> : null}
                <span className="mt-2 block">{p.price ? <span className="font-heading text-[1.3rem] leading-none">{p.price}</span> : <span className="text-sm text-muted-foreground">Price on Application</span>}</span>
                {p.discontinued ? <span className="mt-1 block text-sm font-medium text-destructive">No longer listed by the supplier</span> : null}
              </Link>
              <span className="absolute left-2.5 top-2.5">
                <FavouriteButton productId={p.id} name={p.name} on />
              </span>
              <div className="mt-2 flex flex-wrap items-center gap-x-4">
                <Link href={`/catalogue/similar?product=${p.id}`} aria-label={`Find similar to ${p.name}`} className="inline-flex min-h-11 items-center text-[13px] underline underline-offset-4 pointer-fine:min-h-8">
                  Find Similar
                </Link>
              </div>
              {collections.length ? (
                <details className="mt-1 text-sm">
                  <summary className="inline-flex min-h-11 cursor-pointer items-center underline underline-offset-4 pointer-fine:min-h-8">
                    Collections<span className="sr-only"> for {p.name}</span>
                  </summary>
                  <div className="mt-1 rounded-xl bg-card p-3 ring-1 ring-foreground/[0.06]">
                    <CollectionPicker productId={p.id} collections={collections} memberOf={p.collectionIds} />
                  </div>
                </details>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-8 max-w-xl text-muted-foreground">
          {current ? `Nothing is in ${current.name} yet. Open a favourite's Collections and tick it.` : "No favourites yet. Choose the star on any product in the catalogue and it is kept here for the whole studio."}
        </p>
      )}
    </>
  );
}
