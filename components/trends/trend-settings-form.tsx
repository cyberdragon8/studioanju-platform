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
import { STRENGTH_CAP, strengthLabels } from "@/lib/trends/rules";
import { trendSettingsSchema, type TrendSettingsInput } from "@/lib/trends/validation";

// The same three parts on every tile: the name, the cap, and one short hint. The numbers come from STRENGTH_CAP.
const pct = (s: TrendSettingsInput["strength"]) => `Up to ${Math.round(STRENGTH_CAP[s] * 100)}%`;
const strengths: Choice<TrendSettingsInput["strength"]>[] = [
  { value: "subtle", label: strengthLabels.subtle, line: pct("subtle"), hint: "A light nudge", icon: Feather },
  { value: "balanced", label: strengthLabels.balanced, line: pct("balanced"), hint: "A clear lean", icon: Scale },
  { value: "strong", label: strengthLabels.strong, line: pct("strong"), hint: "Fit still leads", icon: Zap },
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
        {/* mb-5 keeps a clear gap above the save bar, so a chosen tile's outline is never touched or covered. */}
        <div className="mt-4 mb-5 border-t border-border/70 pt-4">
          <ChoiceTiles<TrendSettingsInput, TrendSettingsInput["strength"]> name="strength" legend="Strength, the Most a Trend Adds to a Score" options={strengths} />
        </div>
        <SaveBar label="Save Settings" error={error} sticky={false} />
      </form>
    </FormProvider>
  );
}
