'use client';

import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Mail, MapPin, Phone } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Field, Input, Textarea } from '@/components/ui/primitives';
import { useStoreConfig } from '@/components/store/cart';
import { WHATSAPP, WhatsAppIcon, whatsappLink } from '@/components/store/whatsapp';
import { api, errorMessage } from '@/lib/api';

export default function Contact() {
  const cfg = useStoreConfig();
  const b = cfg.data?.brand;
  const [f, setF] = useState({ name: '', phone: '', email: '', orderNumber: '', subject: '', message: '' });
  const [sent, setSent] = useState(false);
  const m = useMutation({
    mutationFn: () => api('/store/contact', { body: { ...f, phone: f.phone || undefined, email: f.email || undefined, orderNumber: f.orderNumber || undefined } }),
    onSuccess: () => setSent(true),
    onError: (e) => toast.error(errorMessage(e)),
  });
  const s = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });
  return (
    <div className="container grid gap-12 py-14 lg:grid-cols-[1fr_1.3fr]">
      <div>
        <h1 className="display text-4xl sm:text-5xl">Contact us</h1>
        <p className="mt-3 max-w-sm text-muted-foreground">Questions about sizing, an order, or a return? We usually reply within a few hours, Saturday to Thursday.</p>
        <a href={whatsappLink('Hi RD-Sun! I have a question.')} target="_blank" rel="noopener noreferrer" className="mt-8 inline-flex h-12 items-center gap-2.5 bg-[#25D366] px-6 text-[12px] font-semibold uppercase tracking-[0.12em] text-white transition-opacity hover:opacity-90"><WhatsAppIcon className="h-5 w-5" /> Chat on WhatsApp</a>
        <p className="mt-2 text-xs text-muted-foreground">Fastest reply — {WHATSAPP.display}</p>
        <ul className="mt-8 space-y-4 text-sm">
          {b?.supportPhone && <li className="flex items-center gap-3"><Phone className="h-4 w-4 text-brand" /><a href={`tel:${b.supportPhone}`}>{b.supportPhone}</a></li>}
          {b?.supportEmail && <li className="flex items-center gap-3"><Mail className="h-4 w-4 text-brand" /><a href={`mailto:${b.supportEmail}`}>{b.supportEmail}</a></li>}
          {b?.address && <li className="flex items-center gap-3"><MapPin className="h-4 w-4 text-brand" />{b.address}</li>}
        </ul>
      </div>
      {sent ? (
        <div className="rounded-2xl border p-10 text-center"><h2 className="text-xl font-light">Message received</h2><p className="mt-2 text-sm text-muted-foreground">Thank you, {f.name.split(' ')[0]}. We’ll get back to you soon.</p></div>
      ) : (
        <form onSubmit={(e) => { e.preventDefault(); m.mutate(); }} className="grid gap-4 rounded-2xl border p-6 sm:grid-cols-2">
          <Field label="Name" required><Input value={f.name} onChange={s('name')} required minLength={2} /></Field>
          <Field label="Phone"><Input type="tel" value={f.phone} onChange={s('phone')} /></Field>
          <Field label="Email"><Input type="email" value={f.email} onChange={s('email')} /></Field>
          <Field label="Order number (if any)"><Input value={f.orderNumber} onChange={s('orderNumber')} /></Field>
          <Field label="Subject" required className="sm:col-span-2"><Input value={f.subject} onChange={s('subject')} required minLength={3} /></Field>
          <Field label="Message" required className="sm:col-span-2"><Textarea rows={5} value={f.message} onChange={s('message')} required minLength={10} /></Field>
          <Button type="submit" size="lg" className="rounded-none text-[12px] font-semibold uppercase tracking-[0.14em] sm:col-span-2" loading={m.isPending}>Send message</Button>
        </form>
      )}
    </div>
  );
}
