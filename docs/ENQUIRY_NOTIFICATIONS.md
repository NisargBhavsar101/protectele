# Enquiry notifications: setup guide

Every enquiry from the website is:

1. **saved** in Supabase and shown in the admin dashboard, with a sound and browser alert while it's open;
2. **sent on WhatsApp** to **+91 6354565312** automatically.

The WhatsApp message includes the customer's name, phone, email, company, every product with its quantity, and the message.

There is no Resend, no Edge Function and no command line. Everything runs inside your Supabase database. The WhatsApp message is delivered by **CallMeBot**, a free service: no account, just a free key it sends you on WhatsApp.

> **About email:** automatic email is switched off. Every email-sending service needs an account or key, and you asked to keep this simple. Every enquiry is still saved in Supabase and visible in the admin dashboard.

---

## Setup: 3 steps, about 10 minutes

### Step 1: Run the new database file

You have already run `20261221000000_enquiry_email_notifications.sql`. **Don't run that one again.**

Run only `20261222000000_simple_enquiry_notifications.sql`. If you ran an earlier version of this file, run it again: it is safe to run more than once.

1. Open your project at <https://supabase.com/dashboard>.
2. In the left menu, click **SQL Editor**, then **New query**.
3. Open `supabase/migrations/20261222000000_simple_enquiry_notifications.sql` in VS Code, select everything (Ctrl+A), copy it (Ctrl+C) and paste it into the SQL Editor.
4. Click **Run**. You should see *Success. No rows returned*.

Enquiries saved before this step are not sent automatically. You can send any of them with the **Retry** button in the admin.

### Step 2: Get your free WhatsApp key (on the phone with +91 6354565312)

The key only works for the phone that asks for it, so do this **on the WhatsApp of +91 6354565312**:

1. Open CallMeBot's WhatsApp page, <https://www.callmebot.com/blog/free-api-whatsapp-messages/>, and note the **bot phone number** shown there. Use the number on that page; it changes from time to time.
2. Save that number in your phone's contacts (any name, for example *CallMeBot*).
3. In WhatsApp, send this exact message to that contact:
   ```
   I allow callmebot to send me messages
   ```
4. Within about 2 minutes you get a reply like *"API Activated for your phone number. Your APIKEY is 123456"*. Copy the number.
   - No reply? Wait 24 hours and try again (CallMeBot's own advice).

### Step 3: Save the key in Supabase

In **SQL Editor → New query**, paste this line with your key in place of `123456`, then click **Run**:

```sql
select public.setup_enquiry_notifications('123456');
```

It answers: *Saved. New enquiries will be sent to WhatsApp +916354565312.*

The key is stored encrypted in Supabase Vault and never appears in the website's code.

---

## Test it

1. Open your website and send a test enquiry through the form.
2. Within a minute, a WhatsApp message arrives on +91 6354565312:
   ```
   *New enquiry – Protect Electricals*

   Name: Ravi Patel
   Phone: 98765 43210
   Email: ravi@example.com

   *Products*
   • JB 16A Plug (Model JB-16) – 3 pin × 20
   • Dolphin sensors × 5

   *Message*
   Need a quotation
   ```
3. In the admin panel, open **Enquiries** and click the test enquiry. It shows ✅ *WhatsApp sent to +91 6354565312*.

---

## What you'll see in the admin panel

Each enquiry shows its **WhatsApp** status:

| Line | Meaning |
| --- | --- |
| Green: *sent* | Delivered to CallMeBot. |
| Grey with a spinner: *Sending…* | In progress; it updates within a minute. |
| Amber: *trying again at …* | It didn't work yet; the reason is shown and the system retries automatically. |
| Red: *failed after 8 attempts* | It gave up. Fix the reason shown, then click **Retry**. |

Enquiries whose WhatsApp failed show a red **Not sent** tag in the list.

**Retry** never re-sends a message that was already delivered.

Everything else works as before:
- the live enquiry list, new-enquiry badge, sound and browser alerts;
- the customer's own "Send on WhatsApp" button.

Enquiries sent with that button are notified too, labelled *(Sent with the WhatsApp button)*.

## Good to know

- **The enquiry is always saved first.** If WhatsApp is down, nothing is lost: the message retries for up to about a day, and the enquiry is always in the admin.
- **No duplicates.**
  - Each enquiry gets exactly one WhatsApp.
  - If a customer double-clicks Send, or uses the form and the WhatsApp button for the same request within 10 minutes, you're notified once.
- **Free service, personal use.** CallMeBot's free API is meant for personal notifications like these. It is a free community service, so check the admin dashboard now and then too.

## If a WhatsApp doesn't arrive

Open the enquiry in the admin panel. The amber or red line tells you why:

| Message | What to do |
| --- | --- |
| *Waiting for setup: the WhatsApp (CallMeBot) key is not saved yet* | Do Step 3. |
| *CallMeBot …: APIKey is invalid* | The key was mistyped, or it came from a different phone. Repeat Steps 2 and 3 on +91 6354565312. |
| It stays *Sending…* and nothing changes | In Supabase, open **Database → Extensions** and check that **pg_cron** and **pg_net** are on. Then run Step 1's file again. |

To see recent results, run this in the SQL Editor:

```sql
select e.full_name, n.status, n.attempts, n.last_error, n.sent_at
from enquiry_notifications n join enquiries e on e.id = n.enquiry_id
where n.channel = 'whatsapp'
order by n.created_at desc limit 10;
```

## Changing the WhatsApp number

The number is written in one place: the function `enquiry_notify_recipient` near the top of `20261222000000_simple_enquiry_notifications.sql`.

To change it:
1. Edit the number there.
2. Run that `create or replace function public.enquiry_notify_recipient …` block in the SQL Editor.
3. Get a CallMeBot key from the new phone (Steps 2 and 3).
