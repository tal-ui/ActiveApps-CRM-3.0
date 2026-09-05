// The privacy policy, as markdown for lib/markdown.tsx. It is public at
// /privacy — App Review requires a privacy-policy URL for any app with
// accounts — and it describes what the code actually does, so keep it in
// step: a new processor (an API the app starts calling) belongs in "Who
// else processes it", and the date below moves with every change.
export const PRIVACY_UPDATED = "5 September 2026";

export const PRIVACY_POLICY = `
  This policy explains what ActiveApps CRM (the CRM, the app) collects, why,
  where it is kept and who else handles it. It covers the web app at
  crm.activeapps.io and the iOS app, which are the same software.

  ## Who uses the CRM
  The CRM is a workspace for one business. There is no public sign-up: an
  administrator of that workspace creates every account. If you have an
  account, your workspace's administrator is responsible for the data in it,
  and ActiveApps operates the software on their behalf.

  ## What is collected
  - **Your account.** The email address and name your administrator entered,
    your role, and whether the account is active.
  - **What you enter.** The records the CRM exists to hold: leads, accounts,
    contacts, opportunities, quotes, projects, tasks, time entries, invoices,
    notes and activities. These often contain the business contact details
    of third parties, such as people at client companies.
  - **Files you attach.** Documents and photos you choose to attach to a
    record. The iOS app asks for photo-library or camera permission only
    when you attach, and uses it only for that.
  - **An audit trail.** Changes made through the Settings area are logged
    with the email address of the person who made them, so an administrator
    can see who changed what.
  - **On your device.** A sign-in session so you stay signed in, your theme
    choice, and the last ten records you opened, kept in your browser or the
    app's own storage.

  The CRM has no advertising, no analytics and no tracking. It does not read
  your contacts, location or calendar.

  ## Where it is kept
  Data is stored in a Supabase database and file storage hosted on Amazon
  Web Services in the US East (N. Virginia) region. Every connection is
  encrypted in transit. Access is enforced in the database itself: only
  signed-in members of the workspace can read or change its records.

  ## Who else processes it
  - **Supabase** hosts the database, sign-in and file storage.
  - **Vercel** serves the web app and keeps ordinary web-server request logs.
  - **Anthropic** receives the contents of a record, and closely related
    records, only when a member asks for an AI insight on that record, and
    only if an administrator has connected an API key. Nothing is sent
    otherwise.
  - **Green Invoice** receives invoice details when a member issues or
    previews a tax invoice through that service.
  - **Slack** receives notifications if an administrator has connected a
    Slack workspace.
  - **Your workspace's own email service** delivers monthly summary emails
    to clients, using the sender your administrator configured.
  - **Exchange-rate services** (open.er-api.com, frankfurter.dev) are asked
    for currency rates. No personal data is sent to them.
  - **Google Fonts** serves the app's monospace typeface when it loads, which
    shows Google your IP address as any web request does.

  None of these providers may use the data for their own purposes.

  ## How long it is kept
  Records stay for as long as the workspace uses the CRM. Members can delete
  records themselves, and some deletions can be undone by an administrator
  from Settings → Maintenance. When a workspace stops using the CRM, its data
  is deleted from the database and file storage on request.

  ## Your rights
  You can ask your workspace's administrator to correct or delete data about
  you, or to close your account. If you are a client of a business that uses
  the CRM and want to know what it holds about you, contact that business.

  ## Children
  The CRM is a business tool and is not directed at anyone under 16.

  ## Changes
  When this policy changes, the date at the top changes with it and the new
  version is published at this address.

  ## Contact
  ActiveApps, [activeapps.io](https://activeapps.io).
`;
