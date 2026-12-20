"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Feather, Scale, Zap } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { FormProvider, useController, useForm } from "react-hook-form";
import { toast } from "sonner";
import { saveTrendSettings } from "@/app/(app)/settings/trends/actions";
import { applyServerErrors, genericFailure } from "@/components/form/field";
import { cardForm, ChoiceTiles, SaveBar, SwitchRow, type Choice } from "@/components/settings/kit";
import { trendSettingsSchema, type TrendSettingsInput } from "@/lib/trends/validation";

const strengths: Choice<TrendSettingsInput["strength"]>[] = [
  { value: "subtle", label: "Subtle", line: "Trends add up to 10% of a result's score.", icon: Feather },
  { value: "balanced", label: "Balanced", line: "Up to 20%.", icon: Scale },
  { value: "strong", label: "Strong", line: "Up to 30%. The brief and fit still lead.", icon: Zap },
];

function Switch({ name, label, line }: { name: keyof Omit<TrendSettingsInput, "strength">; label: string; line: string }) {
  const { field } = useController<TrendSettingsInput>({ name });
  return <SwitchRow label={label} line={line} on={Boolean(field.value)} onChange={(next) => field.onChange(next)} />;
}

/** The How It Is Used switches. Every one is off until an admin turns it on. */
export function TrendSettingsForm({ initial }: { initial: TrendSettingsInput }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const form = useForm<TrendSettingsInput>({ resolver: zodResolver(trendSettingsSchema), defaultValues: initial });
  const onSubmit = form.handleSubmit(async (values) => {
    setError(null);
    try {
      const result = await saveTrendSettings(values);
      if (!result.ok) {
        if ("fieldErrors" in result) applyServerErrors<TrendSettingsInput>(form.setError, result.fieldErrors);
        else setError(result.formError);
        return;
      }
      form.reset(values);
      toast.success("Trend settings saved");
      router.refresh();
    } catch {
      setError(genericFailure);
    }
  });

  return (
    <FormProvider {...form}>
      <form onSubmit={onSubmit} noValidate aria-label="How trends are used" className={cardForm}>
        <div className="grid gap-2 divide-y divide-border/60 [&>*]:pt-2 [&>*:first-child]:pt-0">
          <Switch name="collect" label="Collect Monthly Trend Briefs" line="On the 1st of each month at 6am, read the feeds and draft a brief for you to review." />
          <Switch name="useProducts" label="Use Trends in Product Selection" line="Room schemes, Find Products, Shop This Photo, and Find Similar when picking for a room." />
          <Switch name="useFinishes" label="Use Trends in Finish Selection" line="The suggested finishes when adding a finish to a room." />
          <Switch name="excludeFading" label="Exclude Fading Themes" line="Leave out themes that are losing ground." />
        </div>
        <div className="mt-5 border-t border-border/70 pt-5">
          <ChoiceTiles<TrendSettingsInput, TrendSettingsInput["strength"]> name="strength" legend="Strength" options={strengths} />
        </div>
        <SaveBar label="Save Settings" error={error} />
      </form>
    </FormProvider>
  );
}
