'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import Image from 'next/image';
import { useAuth } from '@/context/AuthContext';

const APP_STORE_URL = 'https://apps.apple.com/ca/app/sama-doom/id6739324174?l=fr-CA';
const PLAY_STORE_URL = 'https://play.google.com/store/apps/details?id=com.mycompany.daara&pcampaignid=web_share';

const NAV = [
  { label: 'À propos', href: '#apropos' },
  { label: 'Fonctionnalités', href: '#fonctionnalites' },
  { label: 'Espaces', href: '#espaces' },
  { label: 'Télécharger', href: '#telecharger' },
];

const FEATURES = [
  { icon: '📖', title: 'Suivi du Coran', desc: 'Progression par sourate, avec les versets validés par le professeur. Les parents la suivent aussi.' },
  { icon: '🎥', title: 'Cours en direct', desc: 'Cours vidéo avec le professeur, partage d’écran et de documents PDF ou images.' },
  { icon: '🕌', title: 'Heures de prière', desc: 'Rappels des cinq prières avec l’adhan, selon votre position.' },
  { icon: '👨‍👩‍👧', title: 'Espace parent', desc: 'Suivez l’assiduité et la progression de vos enfants en un coup d’œil.' },
  { icon: '🔔', title: 'Notifications', desc: 'Soyez prévenu dès qu’un cours démarre, sur iPhone comme sur Android.' },
  { icon: '🛡️', title: 'Données protégées', desc: 'Vos informations restent confidentielles et sécurisées.' },
];

const ROLES = [
  { key: 'eleve', label: 'Élève', subtitle: 'Cours, Coran et progression', emoji: '🎓', color: '#2563EB', bg: '#EFF6FF', border: '#BFDBFE' },
  { key: 'parent', label: 'Parent', subtitle: 'Suivez la scolarité de vos enfants', emoji: '👨‍👩‍👧', color: '#DB2777', bg: '#FDF2F8', border: '#FBCFE8' },
  { key: 'professeur', label: 'Professeur', subtitle: 'Gérez vos élèves et vos cours', emoji: '📋', color: '#059669', bg: '#ECFDF5', border: '#A7F3D0' },
  { key: 'admin', label: 'Admin', subtitle: 'Administration de l’établissement', emoji: '⚙️', color: '#7C3AED', bg: '#F5F3FF', border: '#DDD6FE' },
  { key: 'musulman', label: 'Espace Musulman(e)', subtitle: 'Prières, Coran, Qibla, Douas', emoji: '🕌', color: '#B45309', bg: '#FFFBEB', border: '#FDE68A' },
];

function StoreButtons({ center = false }: { center?: boolean }) {
  const base = 'flex items-center gap-3 rounded-xl px-5 py-3 text-left transition hover:-translate-y-0.5 hover:shadow-lg';
  return (
    <div className={`flex flex-col sm:flex-row gap-3 ${center ? 'items-center justify-center' : ''}`}>
      <a href={APP_STORE_URL} target="_blank" rel="noreferrer" className={`${base} bg-black text-white border border-white/20 w-full sm:w-auto`}>
        <span className="text-2xl" aria-hidden>🍎</span>
        <span className="leading-tight">
          <span className="block text-[11px] opacity-80">Télécharger sur</span>
          <span className="block text-base font-bold">App Store</span>
        </span>
      </a>
      <a href={PLAY_STORE_URL} target="_blank" rel="noreferrer" className={`${base} bg-black text-white border border-white/20 w-full sm:w-auto`}>
        <span className="text-2xl" aria-hidden>▶️</span>
        <span className="leading-tight">
          <span className="block text-[11px] opacity-80">Disponible sur</span>
          <span className="block text-base font-bold">Google Play</span>
        </span>
      </a>
    </div>
  );
}

export default function Home() {
  const { user, loading } = useAuth();
  const router = useRouter();
  const [menu, setMenu] = useState(false);

  useEffect(() => {
    if (!loading && user) router.replace('/dashboard');
  }, [user, loading, router]);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-green-50">
        <div className="text-center">
          <div className="text-5xl mb-4">📖</div>
          <p className="text-gray-500">Chargement…</p>
        </div>
      </div>
    );
  }
  if (user) return null;

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 overflow-x-hidden">
      {/* NAV : « Se connecter » reste toujours visible, même sur téléphone */}
      <header className="sticky top-0 z-50 bg-white/95 backdrop-blur border-b border-slate-200">
        <div className="mx-auto max-w-6xl flex items-center justify-between gap-2 px-4 h-16">
          <Link href="/" className="flex items-center gap-2 min-w-0">
            <Image src="/logo.png" alt="Sama Doom" width={36} height={36} className="rounded-lg object-contain" />
            <span className="font-black tracking-wide text-[#0D3320] truncate">SAMA DOOM</span>
          </Link>
          <nav className="hidden md:flex items-center gap-6 text-sm text-slate-700">
            {NAV.map(n => <a key={n.href} href={n.href} className="hover:text-[#0D3320] font-medium">{n.label}</a>)}
          </nav>
          <div className="flex items-center gap-2 shrink-0">
            <Link href="/login" className="rounded-lg bg-[#0D3320] px-4 py-2 text-sm font-bold text-white hover:bg-[#164d31]">Se connecter</Link>
            <button type="button" onClick={() => setMenu(m => !m)} aria-label="Menu" aria-expanded={menu}
              className="md:hidden rounded-lg border border-slate-300 px-3 py-2 text-lg leading-none">{menu ? '✕' : '☰'}</button>
          </div>
        </div>
        {menu && (
          <nav className="md:hidden border-t border-slate-200 bg-white px-4 py-2">
            {NAV.map(n => (
              <a key={n.href} href={n.href} onClick={() => setMenu(false)} className="block py-3 text-slate-700 font-medium border-b border-slate-100 last:border-0">{n.label}</a>
            ))}
          </nav>
        )}
      </header>

      {/* HERO */}
      <section className="relative bg-gradient-to-br from-[#0D3320] via-[#1a5c38] to-[#2d7a4f] text-white overflow-hidden">
        <div className="absolute -right-24 -top-24 h-72 w-72 rounded-full bg-[#C9A84C]/10 blur-2xl" aria-hidden />
        <div className="mx-auto max-w-6xl px-4 py-14 md:py-20 grid md:grid-cols-2 gap-10 items-center">
          <div>
            <span className="inline-block rounded-full border border-[#C9A84C]/40 bg-[#C9A84C]/15 px-4 py-1 text-xs sm:text-sm font-semibold text-[#E6C766]">⭐ Éducation • Partage • Réussite</span>
            <h1 className="mt-5 text-5xl sm:text-6xl font-black leading-tight">SAMA <span className="text-[#C9A84C]">DOOM</span></h1>
            <p className="mt-3 text-xl sm:text-2xl font-semibold text-slate-100">L’apprentissage islamique, à portée de main</p>
            <p className="mt-4 text-base text-white/75 leading-relaxed max-w-md">
              Coran, cours en direct avec votre professeur, heures de prière et suivi des parents : tout est réuni dans une seule application.
            </p>
            <div className="mt-8"><StoreButtons /></div>
            <p className="mt-4 text-sm text-white/70">
              Déjà inscrit ? <Link href="/login" className="font-bold text-[#E6C766] underline underline-offset-4">Se connecter sur le web</Link>
            </p>
          </div>
          {/* Aperçu téléphone */}
          <div className="flex justify-center md:justify-end" aria-hidden>
            <div className="relative w-64 rounded-[2.5rem] border-[6px] border-slate-900 bg-[#0f2a1c] p-4 shadow-2xl rotate-2">
              <div className="mx-auto mb-4 h-5 w-24 rounded-full bg-slate-900" />
              <div className="space-y-3">
                <div className="rounded-2xl bg-white/10 p-3"><div className="text-xs text-white/60">Prochaine prière</div><div className="text-lg font-bold text-[#E6C766]">🌙 Isha · 19:42</div></div>
                <div className="rounded-2xl bg-white/10 p-3"><div className="text-xs text-white/60">Coran</div><div className="font-bold">Sourate Al-Mulk</div><div className="mt-2 h-2 rounded-full bg-white/15"><div className="h-2 w-2/3 rounded-full bg-[#C9A84C]" /></div></div>
                <div className="rounded-2xl bg-green-500/90 p-3 text-center font-bold">🟢 Rejoindre le cours</div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* À PROPOS + FONCTIONNALITÉS */}
      <section id="apropos" className="mx-auto max-w-6xl px-4 pt-14 text-center scroll-mt-20">
        <h2 className="text-2xl sm:text-3xl font-extrabold text-[#0D3320]">Une plateforme pour toute la communauté</h2>
        <p className="mx-auto mt-3 max-w-2xl text-slate-600">Sama Doom accompagne les élèves, les parents, les professeurs et les établissements, pour apprendre et progresser ensemble.</p>
      </section>
      <section id="fonctionnalites" className="mx-auto max-w-6xl px-4 py-10 scroll-mt-20 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {FEATURES.map(f => (
          <div key={f.title} className="rounded-2xl bg-white p-5 shadow-sm border border-slate-100">
            <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-green-50 text-2xl">{f.icon}</div>
            <h3 className="mt-3 font-bold text-slate-900">{f.title}</h3>
            <p className="mt-1 text-sm leading-relaxed text-slate-600">{f.desc}</p>
          </div>
        ))}
      </section>

      {/* ESPACES */}
      <section id="espaces" className="bg-white py-14 scroll-mt-20">
        <div className="mx-auto max-w-6xl px-4">
          <h2 className="text-2xl sm:text-3xl font-extrabold text-[#0D3320]">Choisissez votre espace</h2>
          <p className="mt-2 text-slate-600">Connectez-vous à l’espace qui correspond à votre profil.</p>
          <div className="mt-8 grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3 lg:grid-cols-5">
            {ROLES.map(r => (
              <Link key={r.key} href={`/login?role=${r.key}`} style={{ background: r.bg, borderColor: r.border }}
                className="flex flex-col items-center gap-2 rounded-2xl border p-4 sm:p-5 text-center transition hover:-translate-y-1 hover:shadow-md">
                <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-white text-3xl shadow-sm">{r.emoji}</span>
                <span className="font-extrabold text-sm sm:text-base" style={{ color: r.color }}>{r.label}</span>
                <span className="text-xs text-slate-600 leading-snug">{r.subtitle}</span>
              </Link>
            ))}
          </div>
        </div>
      </section>

      {/* TÉLÉCHARGER */}
      <section id="telecharger" className="scroll-mt-20 px-4 py-16">
        <div className="mx-auto max-w-3xl rounded-3xl bg-gradient-to-br from-[#0D3320] to-[#2d7a4f] p-8 sm:p-12 text-center text-white shadow-xl">
          <h2 className="text-2xl sm:text-3xl font-extrabold">Téléchargez l’application</h2>
          <p className="mx-auto mt-3 max-w-md text-white/80">Gratuite à installer, sur iPhone, iPad et Android. Retrouvez vos cours et vos prières où que vous soyez.</p>
          <div className="mt-7"><StoreButtons center /></div>
        </div>
      </section>

      {/* FOOTER */}
      <footer className="bg-slate-800 px-4 py-8 text-slate-300">
        <div className="mx-auto max-w-6xl flex flex-col items-center gap-4 text-center md:flex-row md:justify-between md:text-left">
          <div className="flex items-center gap-2">
            <Image src="/logo.png" alt="" width={32} height={32} className="rounded-md object-contain" />
            <div><div className="font-extrabold text-white text-sm">SAMA DOOM</div><div className="text-xs text-slate-400">La réussite scolaire, ensemble</div></div>
          </div>
          <div className="flex gap-5 text-sm">
            <Link href="/privacy" className="hover:text-white">Confidentialité</Link>
            <Link href="/terms" className="hover:text-white">Conditions</Link>
            <a href="#telecharger" className="hover:text-white">Télécharger</a>
          </div>
          <div className="text-xs text-slate-400">© {new Date().getFullYear()} SAMA DOOM. Tous droits réservés.</div>
        </div>
      </footer>
    </div>
  );
}
