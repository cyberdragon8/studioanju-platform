import type { Metadata } from "next";
import { publicPage } from "@/lib/metadata";
import Link from "next/link";
import { EntityDetails, LegalEmail, LegalPage, type LegalSection } from "@/components/legal/legal-page";
import { isConfirmed, LEGAL_LAST_UPDATED, legalEntity, legalTerms } from "@/lib/legal/entity";

export const metadata: Metadata = publicPage({ title: "Privacy Policy", description: "How Studio Anju collects, uses, stores, shares and protects personal information, and how to ask for access, a correction or make a complaint.", path: "/privacy" });

const name = legalEntity.tradingName;

const summary = [
  <>{name} is a platform that interior design studios use to run their client projects. It is operated from Brisbane, Australia.</>,
  <>A studio decides what client information goes into its projects. If you are a client of a studio, speak to your studio first about your information.</>,
  <>Data and files are stored in Sydney, Australia. Some services we rely on, including artificial intelligence, email and payment services, handle information overseas, mostly in the United States.</>,
  <>Artificial intelligence features help draft briefs, schemes, renders and notes. A person at the studio checks the result. The content needed for each task is sent to the provider of that feature.</>,
  <>We do not sell personal information. We do not use it for advertising. We do not use advertising cookies.</>,
  <>Card details are entered on the payment provider&apos;s own page. We never see or store card numbers.</>,
  <>You can ask to see or correct your information, and you can complain to us and then to the Office of the Australian Information Commissioner.</>,
];

const sections: LegalSection[] = [
  {
    title: "Who We Are and What This Policy Covers",
    body: (
      <>
        <p>
          {name} (&quot;we&quot;, &quot;us&quot;, &quot;our&quot;) operates the {name} platform (the &quot;Platform&quot;). Interior design studios use the Platform to run projects for their clients, from the first brief to delivery.
        </p>
        <EntityDetails />
        <p>This policy explains how we handle personal information under the Privacy Act 1988 (Cth) and the Australian Privacy Principles. It covers:</p>
        <ul>
          <li>people who work at a studio and have an account (&quot;Studio Users&quot;)</li>
          <li>clients of a studio who are invited to view and approve work in the client portal (&quot;Clients&quot;)</li>
          <li>suppliers, trades and other contacts whose details a studio records or writes to through the Platform</li>
          <li>anyone who signs a document online, opens a one time link, or contacts us.</li>
        </ul>
        <p>&quot;Personal information&quot; means information or an opinion about a person who is identified or can reasonably be identified.</p>
      </>
    ),
  },
  {
    title: "Our Two Roles",
    body: (
      <>
        <p>We handle personal information in two different ways. Which one applies changes who you should contact.</p>
        <h3>Information We Handle for Ourselves</h3>
        <p>We decide how this information is used. It includes Studio User account details, sign-in and security records, support requests, billing details for a studio, and our dealings with people who contact us.</p>
        <h3>Information We Handle for a Studio</h3>
        <p>
          A studio puts information about its clients, projects, suppliers and trades into the Platform. The studio decides what is collected, why, and who at the studio can see it. We store and process that information to provide the Platform to the studio, on the
          studio&apos;s instructions.
        </p>
        <p>
          Each studio is responsible for its own privacy practices, including telling its clients how their information is handled. If you are a Client, or a contact of a studio, please contact that studio first. It is best placed to answer questions, give access, or
          correct or delete information. If you contact us, we may pass your request to the studio and will help it respond.
        </p>
      </>
    ),
  },
  {
    title: "The Information We Collect",
    body: (
      <>
        <h3>Studio Users</h3>
        <ul>
          <li>Name, email address and role in the studio.</li>
          <li>Passkeys you add. A passkey is a public key made by your device. Your fingerprint or face scan stays on your device and is never sent to us.</li>
          <li>What you do in the Platform that matters to the studio&apos;s records, such as team changes, sends, approvals and accounting actions.</li>
          <li>Questions you type into the assistant, and your recent assistant chats, which only you can reopen.</li>
          <li>Support requests: your email address, the topic, your message and the page you were on.</li>
        </ul>
        <h3>Clients</h3>
        <ul>
          <li>Name, email address and, if given, a phone or mobile number and a postal or home address.</li>
          <li>Project information: the site address, briefs, budgets, room details and measurements, notes, plans, documents, photos and inspiration images.</li>
          <li>Site visit records: photos, written notes, measurements, voice notes and their transcripts. A studio may also record a meeting and keep the recording and transcript. A recording can include your voice and what you say.</li>
          <li>Your comments, messages, choices and approvals, and when you made them.</li>
          <li>Invoices sent to you and whether they are paid.</li>
        </ul>
        <h3>Suppliers, Trades and Other Contacts</h3>
        <ul>
          <li>Business contact details a studio records, such as a name, an order email address, a phone number and notes.</li>
          <li>Emails a studio sends you through the Platform and your replies, including the sender and recipient addresses.</li>
          <li>Product and price information that suppliers publish or provide to the studio.</li>
        </ul>
        <h3>Signing a Document Online</h3>
        <p>
          When you sign online we keep your name, your email address, the name you type, any signature you draw, the exact words you agreed to, the time, your network (IP) address, your device and browser, and a fingerprint of the document. This is kept as evidence
          of the signature.
        </p>
        <h3>Paying by Card</h3>
        <p>
          Card payments are optional. You enter your card on the payment provider&apos;s own secure page. We never see or store card numbers. We give the payment provider your email address, the amount and what the payment is for. We keep the amount, the time and the
          provider&apos;s reference.
        </p>
        <h3>Sign-In and Security Records</h3>
        <p>
          Each time someone signs in, or enters a wrong code for a real account, we record the time, whether a code or a passkey was used, the device and browser, the network (IP) address, and an approximate location worked out from that network, such as the city and
          country. A studio&apos;s admins can see these records for people in their studio. You can see your own under Settings, Security.
        </p>
        <h3>Technical Information</h3>
        <p>Like most online services, we receive basic technical information when you use the Platform, such as your browser type, the pages you open and error reports. We use it to keep the Platform secure and working well.</p>
      </>
    ),
  },
  {
    title: "How We Collect It",
    body: (
      <>
        <ul>
          <li>
            <strong>From you.</strong> When you sign in, fill in a brief, upload a file, send a message, approve an item, sign a document, pay an invoice or contact us.
          </li>
          <li>
            <strong>From a studio.</strong> A studio invites its team and its clients, and enters or uploads information about clients, projects, suppliers and trades. This means we often receive information about you from the studio and not from you directly.
          </li>
          <li>
            <strong>From your device.</strong> Sign-in records and basic technical information are collected automatically.
          </li>
          <li>
            <strong>From other sources a studio chooses.</strong> For example supplier websites and price lists, public inspiration boards and links, emailed replies from suppliers, and payment updates from the studio&apos;s accounting system or the payment provider.
          </li>
        </ul>
        <p>Accounts are by invitation only. There is no public sign up.</p>
      </>
    ),
  },
  {
    title: "Why We Collect and Use It",
    body: (
      <>
        <p>We collect, hold, use and disclose personal information to:</p>
        <ul>
          <li>provide the Platform to studios, so they can run projects: briefs, design, sourcing, presentations, approvals, signatures, ordering and invoicing</li>
          <li>sign people in with a one time code or a passkey, and keep accounts secure</li>
          <li>send service messages, such as a sign-in code or a notice that a presentation is ready to view</li>
          <li>run the artificial intelligence features a studio chooses to use</li>
          <li>send invoices and payments to the studio&apos;s accounting system, and take card payments, where the studio has turned these on</li>
          <li>keep records of who did what, so decisions are clear later</li>
          <li>give support, fix problems, and understand in general terms how the Platform is used so we can improve it</li>
          <li>prevent misuse, and meet our legal obligations.</li>
        </ul>
        <p>We do not sell personal information. We do not use it for advertising. We only use or disclose it for another purpose if you consent, if you would reasonably expect it and it is related to the original purpose, or if the law requires or allows it.</p>
      </>
    ),
  },
  {
    title: "Anonymity and Not Giving Us Information",
    body: (
      <>
        <p>You can read our public pages, including this policy, without telling us who you are. You can also ask us a general question without giving your name.</p>
        <p>It is not practicable to use an account anonymously or under a made up name. The Platform is by invitation, and a studio needs to know who is viewing and approving its work.</p>
        <p>If you choose not to give some information, you may not be able to sign in, receive text message notices, sign a document online, or pay by card. Your studio can usually offer another way.</p>
      </>
    ),
  },
  {
    title: "Artificial Intelligence Features",
    body: (
      <>
        <p>The Platform includes features that use artificial intelligence (&quot;AI&quot;). A studio chooses whether to use them. They include:</p>
        <ul>
          <li>reading a brief, proposal, price list, plan or other document and turning it into structured information</li>
          <li>drafting briefs, proposals, room schemes, style profiles and emails to suppliers</li>
          <li>describing photos and inspiration images, and suggesting products</li>
          <li>making concept images and room renders</li>
          <li>transcribing voice notes and recordings, and drafting notes from a site visit or meeting</li>
          <li>The assistant, where Studio Users ask questions about their own studio&apos;s records. Clients cannot use the assistant.</li>
        </ul>
        <p>
          To do each task, the content needed for that task is sent to the AI service that performs it. Depending on the task this can include text from a brief or document, plans, photos, audio, product details and the question asked. That content can include
          personal information, such as a name, a site address, the inside of a home or a voice.
        </p>
        <p>These AI services are located overseas. See Where It Is Stored and Overseas Disclosure below.</p>
        <p>We do not sell this content, and we do not use it to train AI models of our own.</p>
        <p>AI output is a draft. It can be wrong. A person at the studio reviews it before it is relied on or shown to a Client.</p>
      </>
    ),
  },
  {
    title: "Automated Decisions",
    body: (
      <>
        <p>We do not use AI or other computer programs to make decisions about people that have a legal effect on them or significantly affect them in a similar way. AI features produce drafts and suggestions for a person at the studio to check.</p>
        <p>Some security controls work automatically. For example, we limit how many sign-in codes can be requested in a short time, and we may block a sign-in code request that appears to come from an automated program. If this stops you signing in, wait a few minutes and try again, or contact your studio or us.</p>
      </>
    ),
  },
  {
    title: "Who We Share It With",
    body: (
      <>
        <p>We share personal information only as needed to provide the Platform:</p>
        <ul>
          <li>
            <strong>Within a studio.</strong> A studio&apos;s team sees that studio&apos;s projects, according to each person&apos;s role. One studio cannot see another studio&apos;s information.
          </li>
          <li>
            <strong>With a studio&apos;s clients.</strong> A Client sees only the projects they have been added to. Clients never see trade costs, supplier discounts or studio margins.
          </li>
          <li>
            <strong>With suppliers and trades.</strong> When a studio sends a request or an order, the supplier receives what the studio chooses to send, which may include a delivery address.
          </li>
          <li>
            <strong>With service providers that help us run the Platform.</strong> These are providers of hosting, database and file storage, AI services, email delivery, text message delivery, card payment processing, usage analytics and security checks. They receive only
            what they need for their service.
          </li>
          <li>
            <strong>With the studio&apos;s accounting system.</strong> If a studio connects its accounting system, we send it the invoices, bills and payments the studio creates, with the contact details of the client or supplier on them: name, email address, phone number and
            address.
          </li>
          <li>
            <strong>With professional advisers, insurers, and a buyer of our business.</strong> Only where needed, and under duties of confidentiality.
          </li>
          <li>
            <strong>Where the law requires or allows it.</strong> For example to a court, a regulator or a law enforcement body.
          </li>
        </ul>
      </>
    ),
  },
  {
    title: "Where It Is Stored and Overseas Disclosure",
    body: (
      <>
        <p>The Platform&apos;s database and file store are in Sydney, Australia. The Platform&apos;s application servers also run in Sydney. Files are private. Nothing in the file store has a public address.</p>
        <p>Some of our service providers are located overseas, or have staff or systems overseas. When we use them, personal information is disclosed to them outside Australia. The likely countries are set out below.</p>
        <table>
          <thead>
            <tr>
              <th>Type of Provider</th>
              <th>What It Receives</th>
              <th>Likely Location</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Hosting, database and file storage</td>
              <td>Everything stored in the Platform</td>
              <td>Stored in Australia (Sydney). The providers are based in the United States and may give support from there or from other countries.</td>
            </tr>
            <tr>
              <td>AI services</td>
              <td>The content needed for each AI task, such as text, documents, plans, photos and audio</td>
              <td>United States. Some AI providers may also process content in other countries, including member states of the European Union such as Germany.</td>
            </tr>
            <tr>
              <td>Email delivery</td>
              <td>The recipient&apos;s email address and the content of the email</td>
              <td>United States</td>
            </tr>
            <tr>
              <td>Text message delivery</td>
              <td>The mobile number and the content of the message</td>
              <td>Australia. The provider may also use systems or staff in other countries.</td>
            </tr>
            <tr>
              <td>Card payment processing</td>
              <td>Email address, the amount, what the payment is for, and the card details you give the provider directly</td>
              <td>United States and other countries where the provider operates</td>
            </tr>
            <tr>
              <td>Accounting system connected by a studio</td>
              <td>Invoices, bills and payments, with client and supplier contact details</td>
              <td>As set out in that provider&apos;s own privacy policy. Likely New Zealand and the United States.</td>
            </tr>
            <tr>
              <td>Usage analytics and security checks</td>
              <td>Pages opened, browser and device type, network address</td>
              <td>United States</td>
            </tr>
          </tbody>
        </table>
        <p>Information also passes through networks in other countries on its way to you, for example if you open the Platform while travelling. It is encrypted while it travels.</p>
        <p>
          Before we disclose personal information to an overseas provider, we take reasonable steps to make sure it handles the information in a way that is consistent with the Australian Privacy Principles. These steps include choosing reputable providers and relying on
          their contract terms about security and confidentiality. Overseas providers may also be required to disclose information under the laws of their own country.
        </p>
      </>
    ),
  },
  {
    title: "Cookies and Analytics",
    body: (
      <>
        <p>A cookie is a small file stored by your browser. We use only the cookies and browser storage needed to run the Platform:</p>
        <ul>
          <li>a cookie that keeps you signed in. It lasts up to 14 days and cannot be read by scripts on the page</li>
          <li>a cookie that keeps a one time presentation link open until the link expires</li>
          <li>cookies that remember how you left the side menu</li>
          <li>a short lived cookie used while a studio admin connects an accounting system</li>
          <li>browser storage that remembers light or dark mode and whether you dismissed a hint.</li>
        </ul>
        <p>
          We use privacy friendly analytics and performance measurement to understand in general terms how the Platform is used and how fast pages load. These tools do not use cookies, do not follow you across other websites, and report in aggregate. We also run a check
          on sign-in code requests to detect automated programs.
        </p>
        <p>We do not use advertising cookies and we do not allow advertising networks on the Platform. You can block or delete cookies in your browser, but you will not be able to stay signed in without the sign-in cookie.</p>
      </>
    ),
  },
  {
    title: "Messages and Marketing",
    body: (
      <>
        <h3>Service Messages</h3>
        <p>The Platform sends messages that are needed to use it or that relate to a project. These include:</p>
        <ul>
          <li>sign-in codes, and a notice when a passkey is added to your account</li>
          <li>an email, and a text message if the studio has your Australian mobile number, when a presentation is ready to view, with one reminder if it is still waiting after three days</li>
          <li>invitations, requests to sign a document, payment confirmations, and messages about your project</li>
          <li>requests and orders a studio sends to its suppliers.</li>
        </ul>
        <p>
          Project messages are sent for the studio and name the studio, so you know who they are from. To stop receiving text messages, ask your studio to remove your mobile number. You cannot opt out of sign-in codes, because they are how you sign in.
        </p>
        <h3>Marketing</h3>
        <p>
          We do not currently send marketing messages through the Platform, and we do not give personal information to anyone else for their marketing. If we send marketing in the future, we will follow the Spam Act 2003 (Cth) and Australian Privacy Principle 7. That
          means we will send it only with your consent, we will clearly say who it is from, and every message will include a simple way to unsubscribe that we will act on within five business days.
        </p>
        <p>A studio that sends its own marketing is responsible for having consent and for following the Spam Act.</p>
      </>
    ),
  },
  {
    title: "Sensitive Information",
    body: (
      <>
        <p>
          The Platform does not ask for sensitive information, such as information about health, racial or ethnic origin, religious beliefs, sexual orientation or criminal record. We ask studios and Clients not to add it unless it is needed for the project and the person
          has agreed.
        </p>
        <p>
          Sometimes a project brief, a photo of a home, a note or a recording will include sensitive information. An example is a health or mobility need that affects a design. If so, we store it with the project for the studio and handle it only to provide the Platform.
          We do not use it for any other purpose.
        </p>
        <p>We do not use voice recordings or photos to identify people.</p>
      </>
    ),
  },
  {
    title: "Children",
    body: (
      <>
        <p>
          The Platform is for adults. We do not knowingly create accounts for people under 18. Photos and notes about a home may incidentally include children. We ask studios to avoid capturing children where they can. If you believe a child&apos;s information should be
          removed, contact the studio or us.
        </p>
      </>
    ),
  },
  {
    title: "How We Keep It Safe",
    body: (
      <>
        <p>We take reasonable steps to protect personal information from misuse, interference, loss, and unauthorised access, change or disclosure. These include:</p>
        <ul>
          <li>access by invitation only, with no passwords to reuse or leak. People sign in with a one time email code or a passkey</li>
          <li>sign-in codes that are stored in a scrambled form, expire after ten minutes and allow only a few attempts</li>
          <li>limits on repeated sign-in and other requests</li>
          <li>roles and permissions checked on our servers for every page and action</li>
          <li>separation between studios, so one studio cannot open another studio&apos;s information</li>
          <li>a private file store, where every file is served only after checking who is asking</li>
          <li>encryption of information in transit, and encryption of stored supplier logins and accounting connection keys</li>
          <li>a record of important actions, and sign-in history that you and your studio&apos;s admins can review</li>
          <li>browser protections that restrict what the pages can load and where they can be shown.</li>
        </ul>
        <p>No online service can promise perfect security. Help us by keeping your email account secure, signing out on shared devices, and telling your studio or us straight away if you think someone else has used your account.</p>
      </>
    ),
  },
  {
    title: "How Long We Keep It",
    body: (
      <>
        <ul>
          <li>Sign-in records are deleted after {legalTerms.signInRecordMonths} months.</li>
          <li>A record of each email and text message sent to you, with whether it was delivered, is kept for 12 months and then deleted. Sign-in codes and private links are never kept in that record.</li>
          <li>Sign-in codes expire after ten minutes. A sign-in session ends after 14 days unless it is renewed by use.</li>
          <li>A one time presentation link, and the access it gives, ends when the link expires. The studio chooses between 1 and 30 days, and can cancel it sooner.</li>
          <li>Project information is kept for as long as the studio keeps it in the Platform. A studio can delete many items itself, such as plans, renders, site visit items and inspiration images. Deleted files are not kept in a recycle bin.</li>
          <li>Signature records, requests sent to suppliers and the record of important actions are kept as business records and cannot be removed by a studio user.</li>
          <li>When someone is removed from a studio&apos;s team, their access ends and they are signed out everywhere straight away. The studio&apos;s records of what they did are kept.</li>
          <li>
            When a studio stops using the Platform, it can ask for a copy of its information for {legalTerms.exportWindowDays} days. We then delete or de-identify the studio&apos;s information within a further {legalTerms.deletionDays} days, unless the law requires us to
            keep it. Copies in backups are overwritten in the normal backup cycle.
          </li>
        </ul>
        <p>Otherwise, we keep personal information only for as long as we need it for the purposes in this policy or as the law requires. We then delete it or de-identify it. Studios may need to keep their own business and tax records for longer.</p>
      </>
    ),
  },
  {
    title: "Data Breaches",
    body: (
      <>
        <p>If we suspect that personal information has been lost, or accessed or disclosed without authority, we will act quickly to contain it and to assess it, and will complete the assessment within 30 days.</p>
        <p>
          If a breach is likely to result in serious harm to any person, we will follow the Notifiable Data Breaches scheme in the Privacy Act. We will tell the affected people and the Office of the Australian Information Commissioner as soon as practicable, and say what
          happened, what information was involved and what people can do.
        </p>
        <p>If the breach involves information we hold for a studio, we will tell that studio without delay and work with it so that affected people are told once and clearly.</p>
      </>
    ),
  },
  {
    title: "Access and Correction",
    body: (
      <>
        <p>You can ask for access to the personal information we hold about you, and ask us to correct it if it is inaccurate, out of date, incomplete, irrelevant or misleading. You can also ask us to delete it.</p>
        <ul>
          <li>
            <strong>Clients and contacts of a studio.</strong> Ask your studio first. It controls your project information and can usually show or correct it straight away.
          </li>
          <li>
            <strong>Studio Users.</strong> A studio admin can correct your name and role. You can see your own sign-in history, devices and passkeys under Settings, Security. For anything else, send a request through <Link href="/help/support">Contact Support</Link> once
            signed in.
          </li>
          <li>
            <strong>Anyone.</strong> Email <LegalEmail value={legalEntity.privacyEmail} />.
          </li>
        </ul>
        <p>
          We may need to confirm who you are before we act. We do not charge for making a request. We will respond within {legalTerms.privacyResponseDays} days. If we refuse access or a correction, for example because it would affect another person&apos;s privacy or the law
          requires us to keep a record, we will give you written reasons and tell you how to complain. If we refuse a correction, you can ask us to attach a statement to the information saying you believe it is incorrect.
        </p>
      </>
    ),
  },
  {
    title: "Complaints",
    body: (
      <>
        <p>
          If you think we have breached the Australian Privacy Principles or mishandled your information, please tell us in writing at <LegalEmail value={legalEntity.privacyEmail} />. Say what happened and what you would like us to do.
        </p>
        <p>
          We will acknowledge your complaint within seven days, look into it, and give you a written response within {legalTerms.privacyResponseDays} days. If we need more time we will tell you why. If the complaint is about information a studio controls, we may also refer
          it to that studio, with your agreement.
        </p>
        <p>If you are not satisfied with our response, or we do not respond in time, you can complain to the Office of the Australian Information Commissioner (OAIC):</p>
        <ul>
          <li>
            Website: <a href="https://www.oaic.gov.au/privacy/privacy-complaints" rel="noreferrer noopener">www.oaic.gov.au</a>
          </li>
          <li>Phone: 1300 363 992</li>
          <li>Post: GPO Box 5288, Sydney NSW 2001</li>
        </ul>
        <p>The OAIC will usually expect you to have complained to us first.</p>
      </>
    ),
  },
  {
    title: "Changes to This Policy",
    body: (
      <>
        <p>
          We may update this policy as the Platform or the law changes. The date at the top shows when it was last updated. If a change significantly affects how we handle your personal information, we will give at least {legalTerms.changeNoticeDays} days notice by email or
          by a notice in the Platform before it takes effect, unless the law requires a faster change.
        </p>
      </>
    ),
  },
  {
    title: "Contact Us",
    body: (
      <>
        <p>For privacy questions, requests and complaints:</p>
        <ul>
          <li>
            Email: <LegalEmail value={legalEntity.privacyEmail} />
          </li>
          {isConfirmed(legalEntity.registeredAddress) ? (
            <li>Post: Privacy Officer, {name}, {legalEntity.registeredAddress}</li>
          ) : null}
          <li>
            In the Platform: <Link href="/help/support">Contact Support</Link>, once signed in
          </li>
        </ul>
        <p>
          See also our <Link href="/terms">Terms of Use</Link>.
        </p>
      </>
    ),
  },
];

export default function PrivacyPage() {
  return (
    <LegalPage
      title="Privacy Policy"
      updated={LEGAL_LAST_UPDATED}
      intro="How Studio Anju collects, uses, stores, shares and protects personal information, and how you can ask about yours."
      summary={summary}
      sections={sections}
    />
  );
}
