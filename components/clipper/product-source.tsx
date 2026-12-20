import { and, asc, eq } from "drizzle-orm";
import { FileText } from "lucide-react";
import { CataloguePicture } from "@/components/catalogue/catalogue-picture";
import { Panel } from "@/components/ui/panel";
import { galleryPicture } from "@/lib/catalogue/picture-src";
import { db } from "@/lib/db";
import { productClips, productDocuments, productImages } from "@/lib/db/schema";
import { formatFileSize, formatTimestamp } from "@/lib/format";
import { RefreshFromSupplier } from "./refresh-from-supplier";

// On a product's page: where a clipped product came from and who added it, its extra pictures and
// specification files, and the button that reads the supplier's page again. Shown for any product with a link.
export async function ProductSource({ studioId, productId, productName, url }: { studioId: string; productId: string; productName: string; url: string | null }) {
  const [[clip], images, documents] = await Promise.all([
    db.select().from(productClips).where(and(eq(productClips.studioId, studioId), eq(productClips.productId, productId))).limit(1),
    db
      .select({ id: productImages.id, thumbPathname: productImages.thumbPathname, width: productImages.width, height: productImages.height, blur: productImages.blur, colour: productImages.colour })
      .from(productImages).where(and(eq(productImages.studioId, studioId), eq(productImages.productId, productId))).orderBy(asc(productImages.sortOrder)),
    db.select().from(productDocuments).where(and(eq(productDocuments.studioId, studioId), eq(productDocuments.productId, productId))).orderBy(asc(productDocuments.createdAt)),
  ]);
  if (!url && !clip && !images.length && !documents.length) return null;

  const added = clip ? `${clip.via === "clipper" ? "Added With the Web Clipper" : "Added From a Link"} by ${clip.addedByName}` : null;
  const notes = [clip?.finish ? { label: "Finish", value: clip.finish } : null, clip?.leadTime ? { label: "Lead Time", value: clip.leadTime } : null].filter((n): n is { label: string; value: string } => Boolean(n));

  return (
    <Panel className="rise mt-6 sm:mt-8" title="Supplier Page" description={added ? `${added} on ${formatTimestamp(clip.createdAt)}${clip.refreshedAt ? `, last refreshed ${formatTimestamp(clip.refreshedAt)}` : ""}.` : "Check this product against its page on the supplier's website."}>
      <div className="grid gap-6">
        {url ? (
          <p className="break-all text-sm text-muted-foreground">
            Source link:{" "}
            <a href={url} target="_blank" rel="noreferrer noopener" className="text-foreground underline underline-offset-4">
              {url}
            </a>
          </p>
        ) : null}

        {notes.length ? (
          <dl className="grid gap-4 text-sm sm:grid-cols-2">
            {notes.map((n) => (
              <div key={n.label}>
                <dt className="text-muted-foreground">{n.label}</dt>
                <dd className="mt-1">{n.value}</dd>
              </div>
            ))}
          </dl>
        ) : null}

        {images.length ? (
          <div>
            <h3 className="text-sm font-medium">More Pictures</h3>
            <ul aria-label="More pictures" className="mt-3 grid grid-cols-3 gap-3 sm:grid-cols-5">
              {images.map((image, i) => (
                <li key={image.id}>
                  <a href={`/api/products/${productId}/gallery/${image.id}`} target="_blank" rel="noreferrer noopener">
                    {/* The thumbnail here; the link opens the full stored picture. */}
                    <CataloguePicture picture={galleryPicture(productId, image, "tile")} alt={`${productName}, picture ${i + 2}`} className="aspect-square w-full rounded-xl bg-white object-contain p-2 ring-1 ring-foreground/[0.06]" />
                  </a>
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        {documents.length ? (
          <div>
            <h3 className="text-sm font-medium">Specification Files</h3>
            <ul aria-label="Specification files" className="mt-3 grid gap-2">
              {documents.map((d) => (
                <li key={d.id} className="flex items-center gap-3 text-sm">
                  <FileText aria-hidden className="size-4 shrink-0 text-muted-foreground" strokeWidth={1.7} />
                  <a href={d.blobPathname ? `/api/products/${productId}/files/${d.id}` : d.sourceUrl} target="_blank" rel="noreferrer noopener" className="min-w-0 truncate font-medium underline underline-offset-4">
                    {d.name}
                  </a>
                  <span className="shrink-0 text-muted-foreground">{d.blobPathname ? `Stored in your library, ${formatFileSize(d.sizeBytes)}` : "On the supplier's site"}</span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        {url ? <RefreshFromSupplier productId={productId} /> : null}
      </div>
    </Panel>
  );
}
