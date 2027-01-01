import { Link } from 'react-router-dom';
import LegalShell from '../components/LegalShell';

export default function TermsOfService() {
  return (
    <LegalShell
      title="Terms of Service"
      subtitle="Clear commercial terms for Parms SmartTap stands, plan tiers, renewals, cancellations, and merchant content responsibilities."
    >
      <section className="space-y-2">
        <h2 className="text-base font-semibold text-[#E5C76B]">1. Service Overview</h2>
        <p>
          Parms SmartTap provides NFC/QR-enabled physical stands paired with hosted public business
          hubs, Google Review Helper pages, and management dashboards for authorized merchants,
          sales staff, and administrators.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-base font-semibold text-[#E5C76B]">2. Starter vs. Growth Plans</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
          <div className="rounded-2xl border border-white/[0.08] bg-[#0B1115] p-4 space-y-1.5">
            <div className="text-sm font-bold text-[#F4F7F6]">Starter Plan</div>
            <div className="text-xs font-semibold text-[#34D399]">One-time setup (₹2,000)</div>
            <p className="text-xs text-[#9CA3AF] leading-relaxed">
              Includes SmartTap stand activation, dual QR kit, core public hub links, and basic
              review helper access with Parms SmartTap branding footer.
            </p>
          </div>
          <div className="rounded-2xl border border-[#D4AF37]/25 bg-[#0B1115] p-4 space-y-1.5">
            <div className="text-sm font-bold text-[#F4F7F6]">Growth Plan</div>
            <div className="text-xs font-semibold text-[#E5C76B]">Monthly subscription (₹499–₹799/mo)</div>
            <p className="text-xs text-[#9CA3AF] leading-relaxed">
              Adds promotional offer banners, expanded branding controls, follow-up tools, and
              white-label footer options subject to active billing status.
            </p>
          </div>
        </div>
      </section>

      <section className="space-y-2">
        <h2 className="text-base font-semibold text-[#E5C76B]">3. Renewals, Holds &amp; Cancellation</h2>
        <ul className="list-disc pl-5 space-y-1.5 text-[#C8D5D0]">
          <li>
            <strong>Transparent Renewals:</strong> Growth subscriptions renew according to the
            agreed billing cycle. Pricing changes are communicated prior to the next renewal.
          </li>
          <li>
            <strong>Cancellation:</strong> You may cancel or downgrade a recurring plan before the
            next billing cycle by contacting Parms Support or submitting a request via our{' '}
            <Link to="/grievance" className="text-[#34D399] underline underline-offset-4">
              Grievance &amp; Requests page
            </Link>
            . Core stand access continues according to your paid Starter entitlement.
          </li>
          <li>
            <strong>Payment Holds &amp; Refunds:</strong> Unpaid overdue balances or chargebacks
            may temporarily place a hub on hold until resolved. Eligible refunds follow our
            verified order policy and original payment method timelines.
          </li>
        </ul>
      </section>

      <section className="space-y-2">
        <h2 className="text-base font-semibold text-[#E5C76B]">4. Merchant Content Responsibility</h2>
        <ul className="list-disc pl-5 space-y-1.5 text-[#C8D5D0]">
          <li>
            Merchants are solely responsible for the accuracy, legality, and permissions of all
            logos, banners, gallery photos, videos, offers, WhatsApp numbers, UPI IDs, and external
            links published on their SmartTap hub.
          </li>
          <li>
            Merchants must not gate, coerce, or incentivize only positive reviews, nor upload
            misleading, infringing, defamatory, or unlawful content.
          </li>
          <li>
            Parms Group Company reserves the right to restrict or remove reported content pending
            review. Anyone can flag content using{' '}
            <Link
              to="/grievance?type=content_report"
              className="text-[#E5C76B] underline underline-offset-4"
            >
              Report Content
            </Link>
            .
          </li>
        </ul>
      </section>

      <section className="space-y-2">
        <h2 className="text-base font-semibold text-[#E5C76B]">5. Account Security &amp; Acceptable Use</h2>
        <p>
          Account owners and staff must keep login credentials confidential and promptly report
          suspected unauthorized access. Automated scraping, brute-force attempts, or bypassing
          access controls are strictly prohibited.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-base font-semibold text-[#E5C76B]">6. Governing Law &amp; Updates</h2>
        <p>
          These terms are governed by the laws of India with jurisdiction in Pune, Maharashtra. We
          may update these terms as SmartTap evolves; continued use after updates indicates
          acceptance of the revised terms.
        </p>
      </section>
    </LegalShell>
  );
}
