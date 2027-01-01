import { Link } from 'react-router-dom';
import LegalShell from '../components/LegalShell';

const GRIEVANCE_EMAIL = import.meta.env.VITE_GRIEVANCE_EMAIL || 'piyushsahu631@gmail.com';

export default function PrivacyPolicy() {
  return (
    <LegalShell
      title="Privacy Policy"
      subtitle="Plain-language summary of what Parms SmartTap collects, why we process it, how long we retain records, and how you can exercise your rights."
    >
      <section className="space-y-2">
        <h2 className="text-base font-semibold text-[#E5C76B]">1. Who We Are</h2>
        <p>
          Parms SmartTap is operated by <strong>Parms Group Company</strong> (Pune, India). This
          policy covers our NFC/QR SmartTap public hubs, Google Review Helper, merchant owner
          dashboard, sales onboarding console, and admin tools.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-base font-semibold text-[#E5C76B]">2. Data We Collect</h2>
        <ul className="list-disc pl-5 space-y-1.5 text-[#C8D5D0]">
          <li>
            <strong>Merchant &amp; Staff Accounts:</strong> Name, business name, city, category,
            username, email, phone number, role, hashed password (Argon2id), and slot/stand details.
          </li>
          <li>
            <strong>Public Hub &amp; Review Helper Visitors:</strong> Basic non-intrusive tap/scan
            telemetry (timestamp, stand slot, event type, and coarse anti-abuse metadata). Optional
            phone/WhatsApp numbers or private feedback notes are collected only if you choose to
            submit them.
          </li>
          <li>
            <strong>Payments &amp; Orders:</strong> Order IDs, plan tiers, amounts, and webhook
            verification status. Full card or bank credentials are handled directly by the payment
            gateway and never stored on our servers.
          </li>
        </ul>
      </section>

      <section className="space-y-2">
        <h2 className="text-base font-semibold text-[#E5C76B]">3. Lawful Grounds &amp; Purposes</h2>
        <p>We process personal data solely for legitimate, specified purposes:</p>
        <ul className="list-disc pl-5 space-y-1.5 text-[#C8D5D0]">
          <li>
            <strong>Contract &amp; Service Delivery:</strong> Providing NFC/QR stands, dashboards,
            account recovery OTPs, billing, and customer support.
          </li>
          <li>
            <strong>Explicit Consent:</strong> Sending optional WhatsApp updates or offers only
            when you actively check the unchecked opt-in box. You may withdraw consent at any time.
          </li>
          <li>
            <strong>Security &amp; Legal Compliance:</strong> Preventing abuse, rate limiting,
            maintaining audit logs, and fulfilling statutory obligations.
          </li>
        </ul>
      </section>

      <section className="space-y-2">
        <h2 className="text-base font-semibold text-[#E5C76B]">
          4. Sub-Processors &amp; Cross-Border Hosting
        </h2>
        <p>
          To keep SmartTap reliable and fast, we rely on carefully selected infrastructure
          providers:
        </p>
        <ul className="list-disc pl-5 space-y-1.5 text-[#C8D5D0]">
          <li><strong>Vercel:</strong> Frontend web application hosting and edge delivery.</li>
          <li><strong>Render:</strong> Backend API hosting and runtime services.</li>
          <li><strong>PostgreSQL:</strong> Managed relational database storage for accounts, slots, orders, and audit records.</li>
        </ul>
        <p className="text-xs text-[#9CA3AF]">
          Infrastructure providers may operate servers in India or other jurisdictions (such as the
          United States or European Union). Transfers follow contractual security safeguards, TLS
          encryption in transit, and strict access controls.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-base font-semibold text-[#E5C76B]">5. Data Retention</h2>
        <p>
          We keep account and business records only while your account remains active or as required
          for tax, accounting, or dispute resolution.{' '}
          <strong>Security and traffic logs are retained for a baseline period of 1 year</strong>{' '}
          for incident response and abuse prevention before scheduled erasure or anonymization.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-base font-semibold text-[#E5C76B]">6. Your Data Principal Rights</h2>
        <p>You may exercise the following rights at any time:</p>
        <ul className="list-disc pl-5 space-y-1.5 text-[#C8D5D0]">
          <li><strong>Access:</strong> Request a summary of personal data associated with your account or phone number.</li>
          <li><strong>Correction:</strong> Update inaccurate or incomplete profile, business, or contact details.</li>
          <li><strong>Erasure:</strong> Request deletion of personal data that is no longer required by law or active contract.</li>
          <li><strong>Grievance Redressal:</strong> Raise a complaint regarding privacy, consent, or content published via a SmartTap hub.</li>
          <li><strong>Right to Nominate:</strong> Nominate another individual to exercise your rights in the event of death or incapacity (Section 14, Rule 14(4)).</li>
        </ul>
        <p className="pt-1">
          Submit any request through our{' '}
          <Link to="/grievance" className="font-semibold text-[#34D399] underline underline-offset-4">
            Grievance &amp; Data Rights page
          </Link>{' '}
          or email{' '}
          <a
            href={`mailto:${GRIEVANCE_EMAIL}`}
            className="font-semibold text-[#E5C76B] underline underline-offset-4"
          >
            {GRIEVANCE_EMAIL}
          </a>
          .
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-base font-semibold text-[#E5C76B]">7. Cookies &amp; Local Storage</h2>
        <p>
          We use essential browser storage solely for authentication session state, theme/splash
          preferences, and offline caching for installed PWAs. We do not sell personal data or run
          third-party ad-tracking pixels on merchant hubs.
        </p>
      </section>
    </LegalShell>
  );
}
