import { createFileRoute } from "@tanstack/react-router";
import { LegalPage, Section, List } from "@/components/LegalPage";
import { CONTACT_EMAIL, SITE_NAME } from "@/lib/legal";

export const Route = createFileRoute("/privacy")({
  head: () => ({
    meta: [
      { title: `Privacy Policy · ${SITE_NAME}` },
      { name: "description", content: `How ${SITE_NAME} handles your data: what is stored, why, where, and how to have it deleted.` },
      { name: "robots", content: "index" },
    ],
  }),
  component: PrivacyPage,
});

function Mail() {
  return <a className="font-bold text-primary" href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>;
}

function PrivacyPage() {
  return (
    <LegalPage
      title="Privacy Policy"
      intro={`${SITE_NAME} is a free kanji study game. It collects as little about you as it can while still saving your progress across devices. There is no advertising and no third-party tracking.`}
    >
      <Section heading="Playing without an account">
        <p>
          You can use the whole game without signing in. Your progress is then kept only in your
          browser's session storage, on your own device. It never reaches our servers, and your
          browser discards it when you close the tab.
        </p>
        <p>
          Your sound and voice preferences, and which game tips you have already seen, are stored
          in your browser's local storage so they survive a reload. They also stay on your device.
        </p>
      </Section>

      <Section heading="Signing in with Google">
        <p>
          If you choose to save your progress to an account, we ask Google only for the
          <strong> openid</strong>, <strong>email</strong> and <strong>profile</strong> scopes. We
          never receive your Google password, and we cannot read your Gmail, contacts, files, or
          any other Google service.
        </p>
        <p>From your Google profile we store:</p>
        <List
          items={[
            "your Google account identifier, which is how we recognise you when you return",
            "your email address, used to identify your account and to contact you about it",
            "your display name and the web address of your profile picture, shown in the app",
          ]}
        />
      </Section>

      <Section heading="Your learning progress">
        <p>
          When you are signed in we store your save data: which kanji you have studied, your review
          schedule, mastery levels, streaks, points, and the regions you have unlocked. A copy is
          also cached in your browser so the game keeps working offline.
        </p>
        <p>This is study data only. We do not collect anything you write beyond your answers in the game.</p>
      </Section>

      <Section heading="The shared map">
        <p>
          While you are signed in and the world map is open, we record the checkpoint you are working
          on, how many seals you have earned, and when you were last on the map. Anyone who opens the
          map, signed in or not, sees your traveller standing at that checkpoint with the first word
          of your display name, your seal count, and whether you are on the map right now. Your
          email address, picture and full name are never shown to other people.
        </p>
        <p>
          You can hide your name in Camp's settings; your traveller then appears as an anonymous
          旅人. Travellers who have not opened the map for 30 days leave it until they return, and
          deleting your account removes your traveller.
        </p>
      </Section>

      <Section heading="News emails">
        <p>
          Now and then we email signed-in learners about new levels and features, using the email
          address from your Google profile. Every such email has a link that unsubscribes you in one
          click, without signing in, and most email apps also show their own Unsubscribe button for
          it. You can turn these emails off and on again in Camp → Settings. Unsubscribing does not
          affect your account or progress. We keep a note that you unsubscribed, and when, so that
          we never email you news again unless you turn it back on.
        </p>
        <p>
          We send these emails through Resend. To see whether an email is useful, Resend records
          when it is opened, using a small image in the email, and which links in it are clicked,
          by passing each link through links.updates.nipporia.com. We use these numbers to decide
          what to write next. If your email app blocks images, opens are not
          recorded.
        </p>
      </Section>

      <Section heading="Daily reminders">
        <p>
          Reminders are off unless you turn them on, with or without an account. When you do, your
          browser creates a push address with its own push service (Google, Apple, Mozilla or
          Microsoft) and gives it to us with the keys that encrypt each message. Alongside it we
          store your time zone, the reminder time you chose, the last day you played on that device,
          and your streak and streak-freeze counts. That is how we send at most one reminder a day, and only on days you
          have not played yet. It is not linked to your account.
        </p>
        <p>
          Turn reminders off in Camp → Settings, or block notifications for the app, and the push
          address stops working; we delete it when you turn reminders off or when the push service
          tells us it has expired. After 30 days without play we stop sending reminders.
        </p>
      </Section>

      <Section heading="Cookies">
        <p>
          We use two cookies, and only after you sign in. One holds your session so you stay signed
          in; it cannot be read by JavaScript. The other protects against cross-site request
          forgery. Both expire after 30 days, or when you sign out.
        </p>
        <p>We set no advertising, analytics, or third-party tracking cookies.</p>
      </Section>

      <Section heading="Information collected automatically">
        <p>
          Our hosting provider records standard server logs for each request — IP address, browser
          user agent, the page requested, and the time. These are used to keep the service running
          and secure, and are kept for 30 days.
        </p>
        <p>
          The app loads its typefaces from Google Fonts, so your browser contacts Google's servers
          and your IP address is visible to Google when it does.
        </p>
      </Section>

      <Section heading="Anonymous usage counts">
        <p>
          To see whether new learners understand the game, the app counts a few moments in a
          learner's first region: starting to learn its words, starting to stack them, finishing
          stacking, finishing Firefly Rescue and earning the first seal. Each one is sent to our own
          API once per device.
        </p>
        <p>
          We store only a running total per day, such as "40 first seals on 18 December". No
          account, device identifier, IP address or cookie is stored with a count, so a count cannot
          be traced back to you.
        </p>
      </Section>

      <Section heading="What we never do">
        <List
          items={[
            "sell or rent your personal information to anyone",
            "share it with advertisers or data brokers",
            "use it to build an advertising or behavioural profile",
            "run third-party analytics, heatmap, or session-recording tools",
          ]}
        />
      </Section>

      <Section heading="Who else processes your data">
        <p>We rely on three providers, each acting only on our instructions:</p>
        <List
          items={[
            "Google Cloud Run hosts the application and the API, in Singapore",
            "Neon hosts the PostgreSQL database, in Singapore",
            "Google provides the sign-in service, if you choose to use it",
          ]}
        />
      </Section>

      <Section heading="How long we keep it">
        <p>
          Account information and progress are kept until you ask us to delete them. Sign-in
          sessions expire after 30 days. Guest progress lives only as long as your browser tab.
        </p>
      </Section>

      <Section heading="Your rights">
        <p>
          You can ask us for a copy of your data, to correct it, or to delete it entirely. Email{" "}
          <Mail /> from the address on your account and we will action it within 30 days. Deleting
          your account removes your profile, sessions, and saved progress permanently.
        </p>
        <p>
          You can also revoke our access at any time from your{" "}
          <a className="font-bold text-primary" href="https://myaccount.google.com/permissions" target="_blank" rel="noreferrer">
            Google account permissions
          </a>
          , though that alone does not delete data already saved here.
        </p>
      </Section>

      <Section heading="Children">
        <p>
          {SITE_NAME} is suitable for all ages, but accounts require a Google account, and Google
          sets its own minimum age for your country. We do not knowingly collect information from
          children below that age. If you believe a child has created an account, contact <Mail />{" "}
          and we will remove it.
        </p>
      </Section>

      <Section heading="Changes to this policy">
        <p>
          If this policy changes materially we will update the date at the top of this page and,
          where the change affects data we already hold, notify signed-in users by email.
        </p>
      </Section>

      <Section heading="Contact">
        <p>Questions about this policy or your data: <Mail />.</p>
      </Section>
    </LegalPage>
  );
}
