export const metadata = { title: 'Privacy policy' };

export default function Privacy() {
  return (
    <article className="container max-w-3xl py-16 text-[15px] leading-relaxed">
      <h1 className="text-3xl font-light tracking-tight">Privacy policy</h1>
      <div className="mt-8 space-y-5 text-muted-foreground">
        <p className="rounded-lg bg-muted p-4 text-xs">Template text — review with your legal adviser and update it to reflect your business before going live.</p>
        <h2 className="text-base font-medium text-foreground">What we collect</h2>
        <p>To deliver your order we collect your name, mobile number(s), delivery address and, optionally, email. When you create an account we store a securely hashed password — never the password itself. We never store card numbers: card, bKash and Nagad payments are processed on the payment provider’s secure pages.</p>
        <h2 className="text-base font-medium text-foreground">How we use it</h2>
        <p>Your details are used to process and deliver orders, send order updates by SMS or email, handle returns and refunds, and prevent fraud. Your name, phone and address are shared with our delivery partner for your parcel only.</p>
        <h2 className="text-base font-medium text-foreground">Who can see it</h2>
        <p>Inside RD-Sun, access to customer information is limited by role, and staff actions are logged.</p>
        <h2 className="text-base font-medium text-foreground">Your choices</h2>
        <p>You can view and update your details in your account, or contact us to request correction or deletion of your data, subject to records we must keep for accounting purposes.</p>
        <h2 className="text-base font-medium text-foreground">Cookies</h2>
        <p>We use essential cookies only: to keep you signed in, protect forms against forgery and remember your bag.</p>
      </div>
    </article>
  );
}
