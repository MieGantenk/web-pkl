import "server-only";

import { cache } from "react";
import { redirect } from "next/navigation";
import { connection } from "next/server";

import { createClient } from "@/lib/supabase/server";
import { roleHome, type Role } from "@/lib/navigation";
import type { Profile } from "@/lib/profile";

export const getCurrentProfile = cache(async (): Promise<Profile | null> => {
  await connection();

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return null;
  }

  const { data, error } = await supabase
    .from("pengguna")
    .select("id, nama_lengkap, peran, avatar_url, aktif")
    .eq("id", user.id)
    .maybeSingle();

  if (error) {
    throw new Error("Gagal memuat profil pengguna.");
  }

  if (!data) {
    return null;
  }

  let ketua_prodi = false;

  if (data.peran === "guru") {
    const { data: guru, error: guruError } = await supabase
      .from("guru")
      .select("ketua_prodi")
      .eq("pengguna_id", user.id)
      .maybeSingle();

    if (guruError) {
      throw new Error("Gagal memuat penugasan Ketua Prodi.");
    }

    ketua_prodi = guru?.ketua_prodi ?? false;
  }

  return { ...data, ketua_prodi };
});

export async function requireProfile() {
  const profile = await getCurrentProfile();

  if (!profile || !profile.aktif) {
    redirect("/login");
  }

  return profile;
}

export async function requireRole(role: Role) {
  const profile = await requireProfile();

  if (profile.peran !== role) {
    redirect(roleHome[profile.peran]);
  }

  return profile;
}

export async function requireKetuaProdi() {
  const profile = await requireRole("guru");

  if (!profile.ketua_prodi) {
    redirect("/guru");
  }

  return profile;
}
