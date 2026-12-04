'use client';
import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/context/AuthContext';
import { useAdminSchool } from '@/lib/adminSchool';

/** Accès réservé aux admins d'école (principal ou co-admin) et au SuperAdmin. */
export function useAdminPage() {
  const { user, profile } = useAuth();
  const router = useRouter();
  const roles = [...(profile?.roles ?? []), profile?.role ?? ''];
  const allowed = roles.includes('admin') || roles.includes('superadmin');
  const school = useAdminSchool(user?.uid);

  useEffect(() => {
    if (profile && !allowed) router.replace('/dashboard');
  }, [profile, allowed, router]);

  return { uid: user?.uid || '', profile, allowed, ...school };
}
