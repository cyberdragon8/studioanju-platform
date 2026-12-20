"use client";

import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { toast } from "sonner";
import { importCsv } from "@/app/(app)/catalogue/actions";
import { FormError } from "@/components/form/field";
import { HelpTip } from "@/components/help-tip";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";

type Preview = { products: number; options: number; rows: number; errors: { line: number; message: string }[]; moreErrors: number };

export function CsvImport({ suppliers, defaultSupplierId, template }: { suppliers: { id: string; name: string }[]; defaultSupplierId: string; template: string }) {
  const router = useRouter();
  const supplierField = useId();
  const fileField = useId();
  const [supplierId, setSupplierId] = useState(defaultSupplierId);
  const [text, setText] = useState<string | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [busy, setBusy] = useState(false);

  async function run(confirm: boolean) {
    setFormError(null);
    if (!supplierId) return setFormError("Choose a supplier");
    if (text === null) return setFileError("Choose a CSV file");
    if (fileError) return;
    setBusy(true);
    const result = await importCsv(supplierId, text, confirm).catch(() => null);
    setBusy(false);
    if (!result) return setFormError("That did not work. Check your connection and try again.");
    if (!result.ok) return setFormError(result.formError);
    if (!result.saved) return setPreview(result);
    toast.success(`${result.products === 1 ? "1 product" : `${result.products} products`} imported`, { description: `${result.created} new, ${result.pricesChanged} price changes.` });
    router.push(`/catalogue?supplier=${supplierId}`);
    router.refresh();
  }

  return (
    <div className="grid max-w-3xl gap-5">
      <div className="grid gap-1.5">
        <Label htmlFor={supplierField}>Supplier</Label>
        <select id={supplierField} value={supplierId} onChange={(e) => { setSupplierId(e.target.value); setPreview(null); }} className="h-11 w-full rounded-md border border-input bg-card px-3.5 text-sm">
          <option value="" disabled>
            Choose a supplier
          </option>
          {suppliers.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
      </div>
      <div className="grid gap-1.5">
        <div className="flex items-center gap-1.5">
          <Label htmlFor={fileField}>Price List File</Label>
          <HelpTip tip="catalogue.csv" />
        </div>
        <input
          id={fileField}
          type="file"
          accept=".csv,text/csv"
          aria-invalid={fileError ? true : undefined}
          aria-describedby={`${fileField}-msg`}
          className="block w-full rounded-xl border border-dashed border-foreground/20 bg-background/60 p-3 text-sm file:mr-4 file:rounded-md file:border-0 file:bg-primary file:px-4 file:py-2 file:text-sm file:font-medium file:text-primary-foreground aria-invalid:border-destructive"
          onChange={async (e) => {
            const file = e.target.files?.[0];
            setPreview(null);
            setText(null);
            if (!file) return setFileError(null);
            if (!/\.csv$/i.test(file.name)) return setFileError("Choose a file that ends in .csv. In Excel, use Save As and pick CSV");
            if (file.size > 2 * 1024 * 1024) return setFileError("That file is larger than 2 MB. Split it into smaller files");
            if (file.size === 0) return setFileError("That file is empty");
            setFileError(null);
            setText(await file.text());
          }}
        />
        <p id={`${fileField}-msg`} role={fileError ? "alert" : undefined} className={fileError ? "text-sm font-medium text-destructive" : "text-sm text-muted-foreground"}>
          {fileError ?? (
            <>
              A CSV file up to 2 MB.{" "}
              <a href={`data:text/csv;charset=utf-8,${encodeURIComponent(template)}`} download="studioanju-price-list-template.csv" className="text-foreground underline underline-offset-4">
                Download a Template
              </a>
            </>
          )}
        </p>
      </div>

      {preview ? (
        <div role="status" className="rounded-xl bg-background/70 p-6 ring-1 ring-foreground/[0.08]">
          <h2 className="text-base">Ready to Import</h2>
          <p className="mt-2">
            {preview.products === 1 ? "1 product" : `${preview.products} products`} with {preview.options === 1 ? "1 option" : `${preview.options} options`}, from {preview.rows === 1 ? "1 row" : `${preview.rows} rows`}. Nothing has been saved yet.
          </p>
          {preview.errors.length ? (
            <>
              <h3 className="mt-5 font-sans text-sm font-semibold tracking-normal">Things to Check ({preview.errors.length + preview.moreErrors})</h3>
              <ul className="mt-2 max-h-56 space-y-1 overflow-y-auto text-sm">
                {preview.errors.map((e, i) => (
                  <li key={i}>
                    <span className="font-medium">Line {e.line}:</span> {e.message}
                  </li>
                ))}
                {preview.moreErrors ? <li>And {preview.moreErrors} more.</li> : null}
              </ul>
            </>
          ) : null}
        </div>
      ) : null}

      <FormError message={formError} />
      <div className="flex items-center gap-4 border-t border-border/70 pt-6">
        {preview && preview.products > 0 ? (
          <Button type="button" size="lg" disabled={busy} onClick={() => run(true)}>
            {busy ? "Importing" : `Import ${preview.products === 1 ? "1 Product" : `${preview.products} Products`}`}
          </Button>
        ) : (
          <Button type="button" size="lg" disabled={busy} onClick={() => run(false)}>
            {busy ? "Checking" : "Check This File"}
          </Button>
        )}
      </div>
    </div>
  );
}
