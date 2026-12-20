"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { saveSupplier } from "@/app/(app)/suppliers/actions";
import { applyServerErrors, EmailField, genericFailure, PhoneField, SwitchField, TextAreaField, TextField } from "@/components/form/field";
import { FieldPair, FormActions, FormPage, FormSection } from "@/components/form/form-page";
import { supplierSchema, type SupplierInput } from "@/lib/validation/catalogue";
import { formatAuPhone } from "@/lib/validation/common";

/** withAddress shows the Address field, once addresses are set up. */
export function SupplierForm({ supplierId, initial, withAddress = false }: { supplierId: string | null; initial: SupplierInput; withAddress?: boolean }) {
  const router = useRouter();
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<SupplierInput>({ resolver: zodResolver(supplierSchema), mode: "onTouched", defaultValues: { ...initial, phone: formatAuPhone(initial.phone) } });

  const onSubmit = form.handleSubmit(async (values) => {
    setFormError(null);
    try {
      const result = await saveSupplier(supplierId, values);
      if (!result.ok) {
        if ("fieldErrors" in result) applyServerErrors<SupplierInput>(form.setError, result.fieldErrors);
        else setFormError(result.formError);
        return;
      }
      toast.success(supplierId ? "Supplier saved" : "Supplier added");
      if (supplierId) {
        form.reset(form.getValues());
        router.refresh();
      } else {
        router.push(`/suppliers/${result.id}`);
        router.refresh();
      }
    } catch {
      setFormError(genericFailure);
    }
  });

  return (
    <FormPage form={form} onSubmit={onSubmit} onCancel={supplierId ? undefined : () => router.push("/suppliers")} label="Supplier details" embedded layout="settings">
      <FormSection title="Supplier" description="Name, website and status.">
        <TextField<SupplierInput> name="name" label="Supplier Name" size="md" maxLength={120} autoComplete="off" />
        <TextField<SupplierInput> name="website" label="Website" size="md" type="url" inputMode="url" placeholder="maker.com.au" autoComplete="off" />
        <SwitchField<SupplierInput> name="active" label="Use This Supplier" tip="supplier.active" description="Off pauses suggestions and imports." />
      </FormSection>
      <FormSection title="Terms" description="Discount, lead time, freight.">
        {/* The unit in brackets is read to screen readers only, as the field already shows it. */}
        <TextField<SupplierInput> name="defaultDiscount" label="Trade Discount (%)" tip="supplier.discount" size="xs" inputMode="decimal" after="%" hint="Off retail" />
        <TextField<SupplierInput> name="leadTimeDays" label="Usual Lead Time (Days)" tip="supplier.leadTime" size="xs" inputMode="numeric" after="days" />
        <TextField<SupplierInput> name="freightNote" label="Freight and Delivery" size="lg" maxLength={300} placeholder="Free delivery over $2,000 in Brisbane metro" autoComplete="off" />
      </FormSection>
      <FormSection title="Contact" description={withAddress ? "Where orders are sent, and where they are." : "Where orders are sent."}>
        <FieldPair>
          <TextField<SupplierInput> name="contactName" label="Contact Name" size="md" maxLength={120} autoComplete="off" />
          <EmailField<SupplierInput> name="orderEmail" label="Email for Orders" tip="supplier.orderEmail" size="md" />
        </FieldPair>
        <FieldPair>
          <PhoneField<SupplierInput> name="phone" label="Phone" size="sm" />
          <TextField<SupplierInput> name="accountNumber" label="Trade Account Number" size="sm" maxLength={80} autoComplete="off" />
        </FieldPair>
        {withAddress ? <TextField<SupplierInput> name="address" label="Address" size="lg" maxLength={200} placeholder="12 Smith St, Richmond VIC 3121" hint="Leave empty for an online store." autoComplete="off" /> : null}
      </FormSection>
      <FormSection title="Notes" description="Only your studio sees these." columns={1}>
        <TextAreaField<SupplierInput> name="notes" label="Notes" rows={3} count={4000} />
      </FormSection>
      <FormActions submitLabel={supplierId ? "Save Supplier" : "Add Supplier"} error={formError} requireChanges={supplierId !== null} back={supplierId ? { href: "/suppliers", label: "Back to Suppliers" } : undefined} />
    </FormPage>
  );
}
