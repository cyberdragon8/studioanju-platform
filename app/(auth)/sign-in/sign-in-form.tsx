"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter } from "next/navigation";
import { useEffect, useId, useState } from "react";
import { Controller, FormProvider, useForm } from "react-hook-form";
import { EmailField } from "@/components/form/field";
import { HelpTip } from "@/components/help-tip";
import { Fingerprint, Mail } from "lucide-react";
import { Button } from "@/components/ui/button";
import { InputOTP, InputOTPGroup, InputOTPSlot } from "@/components/ui/input-otp";
import { Label } from "@/components/ui/label";
import { usePasskeySupport } from "@/components/security/passkey-manager";
import { authClient } from "@/lib/auth/client";
import { signInCodeSchema, signInEmailSchema, type SignInCodeInput, type SignInEmailInput } from "@/lib/validation/auth";

const RESEND_WAIT = 30;

export function SignInForm() {
  const router = useRouter();
  const codeId = useId();
  const [email, setEmail] = useState<string | null>(null);
  const [wait, setWait] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);
  const passkeys = usePasskeySupport();
  const [passkeyBusy, setPasskeyBusy] = useState(false);
  const [passkeyError, setPasskeyError] = useState<string | null>(null);

  const emailForm = useForm<SignInEmailInput>({ resolver: zodResolver(signInEmailSchema), mode: "onTouched", defaultValues: { email: "" } });
  const codeForm = useForm<SignInCodeInput>({ resolver: zodResolver(signInCodeSchema), mode: "onSubmit", defaultValues: { code: "" } });

  useEffect(() => {
    if (wait <= 0) return;
    const t = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(t);
  }, [wait]);

  async function sendCode(address: string) {
    const { error } = await authClient.emailOtp.sendVerificationOtp({ email: address, type: "sign-in" });
    if (error) {
      const message = error.status === 429 ? "Too many requests. Wait a minute and try again." : "We could not send a code just now. Try again shortly.";
      if (email) setNotice(message);
      else emailForm.setError("email", { message });
      return false;
    }
    setWait(RESEND_WAIT);
    return true;
  }

  const submitEmail = emailForm.handleSubmit(async (values) => {
    if (await sendCode(values.email)) setEmail(values.email);
  });

  const submitCode = codeForm.handleSubmit(async (values) => {
    if (!email) return;
    const { error } = await authClient.signIn.emailOtp({ email, otp: values.code });
    if (error) {
      codeForm.reset({ code: "" });
      codeForm.setError("code", {
        message: error.status === 429 ? "Too many attempts. Wait a minute, then send a new code." : "That code is not right or has expired. Check it or send a new code.",
      });
      return;
    }
    router.push("/dashboard");
    router.refresh();
  });

  async function signInWithPasskey() {
    setPasskeyBusy(true);
    setPasskeyError(null);
    const result = await authClient.signIn.passkey().catch(() => ({ error: { status: 0 } }));
    if (result?.error) {
      setPasskeyBusy(false);
      // Covers a closed prompt, a device with no passkey for this site, and a passkey that has been removed.
      return setPasskeyError(result.error.status === 429 ? "Too many attempts. Wait a minute and try again." : "You were not signed in with a passkey. Try again, or use an email code instead.");
    }
    router.push("/dashboard");
    router.refresh();
  }

  if (!email) {
    return (
      <FormProvider {...emailForm}>
        <form onSubmit={submitEmail} noValidate className="grid gap-4 [&_label]:text-[13px] [&_p[role=alert]]:text-[12px] [@media(max-height:860px)]:gap-3">
          <div>
            <h1 className="text-[1.6rem] leading-tight">Sign In to Your Project</h1>
            <p className="mt-1 text-[13px] text-muted-foreground">A one time code by email. No password needed.</p>
          </div>
          <div className="grid gap-3">
            <EmailField<SignInEmailInput> name="email" label="Email Address" autoComplete="email" autoFocus placeholder="name@example.com" size="full" className="h-10" />
            <Button type="submit" variant="outline" className="h-10 w-full text-[13px] transition-[background-color,box-shadow,color] duration-150 hover:bg-foreground/[0.06] hover:ring-foreground/40 [&_svg]:opacity-75 hover:[&_svg]:opacity-100" disabled={emailForm.formState.isSubmitting}>
              <Mail aria-hidden className="size-4" strokeWidth={1.7} />
              {emailForm.formState.isSubmitting ? "Sending Code" : "Email Me a Code"}
            </Button>
            <p className="-mt-1 text-[11px] text-muted-foreground">A 6 digit code to your inbox. Works on any device.</p>
          </div>
          {passkeys ? (
            <div className="grid gap-3">
              <div aria-hidden className="flex items-center gap-3 text-[11px] uppercase tracking-[0.1em] text-muted-foreground">
                <span className="h-px flex-1 bg-border" />
                or
                <span className="h-px flex-1 bg-border" />
              </div>
              <Button type="button" variant="outline" className="h-10 w-full text-[13px] transition-[background-color,box-shadow,color] duration-150 hover:bg-foreground/[0.06] hover:ring-foreground/40 [&_svg]:opacity-75 hover:[&_svg]:opacity-100" disabled={passkeyBusy} onClick={signInWithPasskey}>
                <Fingerprint aria-hidden className="size-4" strokeWidth={1.7} />
                {passkeyBusy ? "Waiting for Your Device" : "Use a Passkey"}
              </Button>
              {passkeyError ? (
                <p role="alert" className="text-[13px] font-medium text-destructive">
                  {passkeyError}
                </p>
              ) : (
                <p className="-mt-1 text-[11px] text-muted-foreground">Face ID, Touch ID or your device PIN.</p>
              )}
            </div>
          ) : null}
        </form>
      </FormProvider>
    );
  }

  const codeError = codeForm.formState.errors.code?.message;

  return (
    <form onSubmit={submitCode} noValidate className="grid gap-4 [&_label]:text-[13px] [&_p[role=alert]]:text-[12px]">
      <div>
        <h1 className="text-[1.6rem] leading-tight">Check Your Email</h1>
        <p className="mt-1 text-[13px] text-muted-foreground">
          If <span className="font-medium text-foreground">{email}</span> has an account, a 6 digit code is on its way.
        </p>
      </div>
      <div className="grid gap-1.5">
        <div className="flex items-center gap-1.5">
          <Label htmlFor={codeId}>Sign In Code</Label>
          <HelpTip tip="auth.code" />
        </div>
        <Controller
          control={codeForm.control}
          name="code"
          render={({ field }) => (
            <InputOTP
              id={codeId}
              maxLength={6}
              inputMode="numeric"
              pattern="[0-9]*"
              autoFocus
              autoComplete="one-time-code"
              aria-invalid={codeError ? true : undefined}
              aria-describedby={codeError ? `${codeId}-error` : undefined}
              value={field.value}
              onChange={(value) => {
                field.onChange(value.replace(/\D/g, ""));
                if (codeError) codeForm.clearErrors("code");
              }}
              onComplete={() => void submitCode()}
            >
              <InputOTPGroup>
                {[0, 1, 2, 3, 4, 5].map((i) => (
                  <InputOTPSlot key={i} index={i} className="size-11 bg-card text-lg" />
                ))}
              </InputOTPGroup>
            </InputOTP>
          )}
        />
        {codeError ? (
          <p id={`${codeId}-error`} role="alert" className="text-sm font-medium text-destructive">
            {codeError}
          </p>
        ) : null}
      </div>
      <Button type="submit" variant="outline" className="h-10 w-full text-[13px] transition-[background-color,box-shadow,color] duration-150 hover:bg-foreground/[0.06] hover:ring-foreground/40 [&_svg]:opacity-75 hover:[&_svg]:opacity-100" disabled={codeForm.formState.isSubmitting}>
        {codeForm.formState.isSubmitting ? "Signing In" : "Sign In"}
      </Button>
      {notice ? (
        <p role="status" className="text-sm text-muted-foreground">
          {notice}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-x-6 gap-y-2 text-[13px]">
        <button
          type="button"
          disabled={wait > 0}
          className="underline underline-offset-4 disabled:text-muted-foreground disabled:no-underline"
          onClick={async () => {
            setNotice(null);
            codeForm.reset({ code: "" });
            if (await sendCode(email)) setNotice("A new code has been sent. Only the newest code works.");
          }}
        >
          {wait > 0 ? `Send a New Code in ${wait}s` : "Send a New Code"}
        </button>
        <button
          type="button"
          className="underline underline-offset-4"
          onClick={() => {
            setEmail(null);
            setNotice(null);
            codeForm.reset({ code: "" });
          }}
        >
          Use a Different Email
        </button>
      </div>
    </form>
  );
}
