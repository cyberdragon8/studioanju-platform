"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import Link from "next/link";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { applyServerErrors, SelectField, TextAreaField, TextField } from "@/components/form/field";
import { FormActions, FormPage } from "@/components/form/form-page";

import { supportRequestSchema, supportTopics, type SupportRequestInput } from "@/lib/validation/support";
import { submitSupportRequest } from "./actions";

export function SupportForm({ email }: { email: string }) {
  const [reference, setReference] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const form = useForm<SupportRequestInput>({
    resolver: zodResolver(supportRequestSchema),
    mode: "onTouched",
    defaultValues: { topic: "", subject: "", message: "" },
  });

  const onSubmit = form.handleSubmit(async (values) => {
    setFailed(false);
    try {
      const result = await submitSupportRequest({ ...values, pageUrl: document.referrer || window.location.href });
      if (!result.ok) {
        applyServerErrors<SupportRequestInput>(form.setError, result.fieldErrors);
        return;
      }
      setReference(result.reference);
    } catch {
      setFailed(true);
    }
  });

  if (reference) {
    return (
      <div role="status" className="rise max-w-3xl rounded-2xl bg-card p-6 shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06] sm:p-8">
        <h2 className="text-[1.75rem] leading-tight">Request Sent</h2>
        <p className="mt-3">
          Thanks. We will reply to <span className="font-medium">{email}</span>. Your reference is <span className="font-medium">{reference}</span>.
        </p>
        <Link href="/help" className="mt-6 inline-block underline decoration-brand underline-offset-4">
          Back to Help Centre
        </Link>
      </div>
    );
  }

  return (
    <FormPage form={form} onSubmit={onSubmit} label="Support request" embedded className="rise max-w-3xl rounded-2xl bg-card p-6 shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06] sm:p-8" bodyClassName="gap-2">
        <SelectField<SupportRequestInput> name="topic" label="Topic" tip="support.topic" placeholder="Choose a topic" options={supportTopics} />
        <TextField<SupportRequestInput> name="subject" label="Subject" maxLength={120} placeholder="A short summary" />
        <TextAreaField<SupportRequestInput> name="message" label="How Can We Help?" tip="support.message" rows={7} className="min-h-40" count={5000} hint={`We will reply to ${email}`} />
        {failed ? (
          <p role="alert" className="text-sm font-medium text-destructive">
            Your request could not be sent. Check your connection and try again.
          </p>
        ) : null}
        <FormActions submitLabel="Send Request" busyLabel="Sending" sticky={false} />
    </FormPage>
  );
}
