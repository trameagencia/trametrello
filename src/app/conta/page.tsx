import { NavLink, TopBar } from "@/components/TopBar";
import { requireProfile } from "@/lib/supabase/server";
import { displayName } from "@/lib/types";
import { PasswordForm } from "./PasswordForm";

export default async function AccountPage() {
  const { profile } = await requireProfile();
  return (
    <div className="flex min-h-screen flex-col bg-canvas">
      <TopBar profile={profile}>
        <NavLink href="/">Quadros</NavLink>
        <NavLink href="/conta">Minha conta</NavLink>
      </TopBar>
      <main className="mx-auto w-full max-w-md space-y-6 px-4 py-8">
        <div>
          <h1 className="text-[22px] font-semibold tracking-tight text-ink">Minha conta</h1>
          <p className="mt-1 text-sm text-ink-2">
            {displayName(profile)} · {profile.email}
          </p>
        </div>
        <PasswordForm />
      </main>
    </div>
  );
}
