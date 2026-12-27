import { Link } from 'react-router-dom'
import { Logo } from '../ui'

const UPDATED = 'June 22, 2026' // change this when the text changes
const PAGES = {
  privacy: ['Privacy Policy', [
    ["Data We Collect", ["• Email address (for account creation)", "• List data you create", "• Google account info (if using Google Sign-In)"]],
    ["How We Use Your Data", ["• To provide the list collaboration service", "• To authenticate your account", "• To share lists with users you specify"]],
    ["Data Storage", ["Your data is stored securely in our database. Passwords are hashed and never stored in plain text."]],
    ["Data Sharing", ["We never sell or share your data with third parties. Lists are only shared with users you explicitly grant access to."]],
    ["Your Rights", ["You can delete your account and all associated data at any time. Contact support for data export requests."]],
    ["Contact", ["For privacy concerns, contact us at privacy@collaborlist.com"]],
  ]],
  terms: ['Terms of Service', [
    ["1. Acceptance of Terms", ["By using CollaborList, you agree to these terms. If you don't agree, please don't use the service."]],
    ["2. Use of Service", ["• You must provide accurate information when creating an account", "• You're responsible for maintaining the security of your account", "• You must not use the service for illegal purposes", "• You must not attempt to disrupt or hack the service"]],
    ["3. Content", ["• You retain ownership of the lists you create", "• You grant us permission to store and display your content", "• You're responsible for the content you create and share", "• We may remove content that violates these terms"]],
    ["4. Service Availability", ["We strive for 99.9% uptime but don't guarantee uninterrupted service. We may perform maintenance or updates as needed."]],
    ["5. Liability", ["CollaborList is provided \"as is\" without warranties. We're not liable for any data loss or damages arising from use of the service."]],
    ["6. Termination", ["We may terminate accounts that violate these terms. You may delete your account at any time."]],
    ["7. Changes", ["We may update these terms occasionally. Continued use after changes constitutes acceptance."]],
    ["8. Contact", ["For questions about these terms, contact us at legal@collaborlist.com"]],
  ]],
}

export default function Legal({ page }) {
  const [title, sections] = PAGES[page]
  return (
    <main className="mx-auto max-w-2xl px-6 py-12">
      <Link to="/" className="inline-flex items-center gap-2.5 rounded"><Logo /><span className="font-display text-lg font-semibold">CollaborList</span></Link>
      <h1 className="mt-10 font-display text-3xl font-semibold">{title}</h1>
      <p className="mt-1 text-sm text-muted">Last updated {UPDATED}</p>
      {sections.map(([heading, lines]) => (
        <section key={heading} className="mt-8"><h2 className="text-lg font-semibold">{heading}</h2>
          {lines.length > 1 ? <ul className="mt-2 list-disc space-y-1 pl-5 text-muted">{lines.map((l) => <li key={l}>{l.replace(/^•\s*/, '')}</li>)}</ul> : <p className="mt-2 text-muted">{lines[0]}</p>}
        </section>
      ))}
    </main>
  )
}
