# Resend Production Setup Guide

This document outlines the necessary steps to transition from sending development/testing emails to sending actual, reliable emails in a production environment using [Resend](https://resend.com/).

## Table of Contents
1. [Prerequisites](#prerequisites)
2. [Step 1: Add Your Domain to Resend](#step-1-add-your-domain-to-resend)
3. [Step 2: Configure DNS Records](#step-2-configure-dns-records)
4. [Step 3: Verify the Domain](#step-3-verify-the-domain)
5. [Step 4: Generate a Production API Key](#step-4-generate-a-production-api-key)
6. [Step 5: Update Application Environment Variables](#step-5-update-application-environment-variables)
7. [Step 6: Update the Sender Address in Code (If Hardcoded)](#step-6-update-the-sender-address-in-code-if-hardcoded)
8. [Step 7: Testing Production Emails](#step-7-testing-production-emails)

---

## Prerequisites
- A Resend account (Free tier is usually fine for getting started, up to 3,000 emails/month).
- A **custom domain name** that you own and have access to its DNS settings (e.g., Cloudflare, GoDaddy, Namecheap, Vercel, Route53).
- Administrative access to the Ishara project's production environment variables (e.g., on your VPS, Vercel, Railway, Render, etc.).

---

## Step 1: Add Your Domain to Resend
By default, Resend only allows you to send emails to the email address associated with your Resend account (for testing). To send emails to *anyone*, you must verify a custom domain.

1. Log in to the [Resend Dashboard](https://resend.com/dashboard).
2. Navigate to the **Domains** tab on the left sidebar.
3. Click the **Add Domain** button.
4. Enter your domain name. 
   > **Best Practice:** It is highly recommended to use a subdomain for sending emails to protect your root domain's reputation. For example, use `mail.yourdomain.com` or `updates.yourdomain.com` instead of just `yourdomain.com`.
5. Select a region (e.g., `us-east-1` or `eu-west-1` depending on where your users/servers are located) and click **Add**.

---

## Step 2: Configure DNS Records
After adding the domain, Resend will provide you with a set of DNS records that you need to add to your domain's DNS provider. These records ensure high deliverability and prove that you own the domain.

Resend typically asks you to add the following records:

1. **DKIM Record (TXT)**
   - Used to cryptographically sign your emails.
2. **SPF Record (TXT)**
   - Used to specify which mail servers are authorized to send email on behalf of your domain.
3. **DMARC Record (TXT)** *(Optional but highly recommended)*
   - Helps protect your domain from unauthorized use (phishing, spoofing).
4. **Return-Path/MX Record** *(If setting up a subdomain)*
   - Used for handling bounces and improving deliverability.

**Action:**
Go to your domain registrar or DNS hosting provider (e.g., Cloudflare) and add the exact records shown in the Resend dashboard.

---

## Step 3: Verify the Domain
Once the DNS records are added:

1. Go back to the Resend Dashboard -> Domains.
2. Click the **Verify DNS Records** button.
3. Wait for the status to change to **Verified**. 
   > *Note: DNS propagation can take anywhere from a few minutes to 24 hours. Usually, with modern providers like Cloudflare, it takes less than 5 minutes.*

Once verified, the domain restriction is lifted, and you can send emails to any recipient address.

---

## Step 4: Generate a Production API Key
You should create a specific API key for your production environment to maintain security and separate metrics from your development environments.

1. In the Resend Dashboard, go to **API Keys**.
2. Click **Create API Key**.
3. Give it a descriptive name (e.g., `Ishara Production Key`).
4. **Permissions:** Set to `Sending access`.
5. **Domain:** Select the domain you just verified (e.g., `mail.yourdomain.com`). By restricting the key to a specific domain, you add an extra layer of security.
6. Copy the generated API key. **You will only be shown this key once.**

---

## Step 5: Update Application Environment Variables
You need to apply the new API key and sender address to the Ishara backend's production environment.

Locate your production environment file (e.g., `.env` on your VPS, or your hosting provider's Secrets/Environment Variables dashboard).

Update the following variables:

```env
# Your new production API key from Step 4
RESEND_API_KEY="re_abc123_production_key_here"

# The email address you want to send FROM. 
# It MUST match the verified domain/subdomain from Step 1.
# Example: If you verified 'mail.ishara.com', the from address must end with '@mail.ishara.com'
RESEND_FROM_EMAIL="Ishara <noreply@mail.yourdomain.com>"
```

**Important:** Restart your backend service/container after changing environment variables so the new values take effect.

---

## Step 6: Update the Sender Address in Code (If Hardcoded)
Ensure that the Ishara backend relies on the `RESEND_FROM_EMAIL` environment variable when constructing the email envelope, rather than having a hardcoded `from:` address like `"onboarding@resend.dev"`.

Check your email sending service (e.g., in `backend/src/services/email.service.ts` or similar):

```javascript
// Example of correct implementation using the environment variable
const resend = new Resend(process.env.RESEND_API_KEY);

await resend.emails.send({
  from: process.env.RESEND_FROM_EMAIL || 'Ishara <noreply@ishara.com>', // Ensure fallback is also correct
  to: user.email,
  subject: 'Welcome to Ishara!',
  html: '<p>Your production email works.</p>'
});
```

---

## Step 7: Testing Production Emails
After deploying the updated environment variables:

1. Trigger an email from the production application (e.g., Sign up a new user, trigger a password reset, or schedule a meeting).
2. Ensure you use an external email address (like a personal Gmail or Outlook account) to verify that emails can be successfully delivered to non-authorized addresses.
3. Check the **Emails** tab in the Resend Dashboard to monitor the delivery status. It will show if the email was `Delivered`, `Bounced`, or `Dropped`.
4. Check the recipient's inbox. If the email lands in the Spam/Junk folder, double-check your DMARC, SPF, and DKIM DNS records.

## Troubleshooting
- **Emails stuck in pending:** Check the Resend dashboard. Your account might be under manual review if it's new.
- **Domain not verifying:** Double-check that there are no conflicting SPF or TXT records for your domain in your DNS settings. Use tools like [MxToolbox](https://mxtoolbox.com/) to verify your records publicly.
- **Unauthorized error:** Make sure the `from:` address exactly matches the verified domain you configured the API key for.
