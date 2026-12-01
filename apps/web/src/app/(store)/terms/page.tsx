export const metadata = { title: 'Terms & conditions' };

export default function Terms() {
  return (
    <article className="container max-w-3xl py-16 text-[15px] leading-relaxed">
      <h1 className="text-3xl font-light tracking-tight">Terms & conditions</h1>
      <div className="mt-8 space-y-5 text-muted-foreground">
        <p className="rounded-lg bg-muted p-4 text-xs">Template text — review with your legal adviser and update it to reflect your business before going live.</p>
        <h2 className="text-base font-medium text-foreground">Orders & pricing</h2>
        <p>All prices are in Bangladeshi Taka (BDT) and include VAT where applicable. An order is accepted once we confirm it. We may cancel an order if an item becomes unavailable or a payment cannot be verified; any amount paid will be refunded in full.</p>
        <h2 className="text-base font-medium text-foreground">Payment</h2>
        <p>We accept cash on delivery, bKash, Nagad and cards. Online payments are confirmed only after verification with the payment provider. If an online payment is not completed within the payment window, the order is cancelled automatically.</p>
        <h2 className="text-base font-medium text-foreground">Delivery</h2>
        <p>Delivery charges and estimates are shown at checkout. Please check your parcel in front of the delivery person where possible.</p>
        <h2 className="text-base font-medium text-foreground">Returns & exchanges</h2>
        <p>Request a return or exchange from your account within the return window shown on the returns page. Items must be unworn, unwashed and with tags attached. Refunds are issued to the original payment method or by bank / mobile transfer after inspection.</p>
      </div>
    </article>
  );
}
