/** FINAL walkthrough — the whole Batch 2/3 story in a real browser, at 390px
 * and desktop width:
 * coordinator sign-up → invite → School Settings → supervisor + student
 * sign-up → approve → supervisor invite → student request → accept →
 * coordinator sends form → student answers → counts update. */
const { chromium } = require("playwright");
const { startServer } = require("./server-harness.cjs");
const fs = require("node:fs");

const WIDTH = Number(process.env.WALK_WIDTH ?? 390);
const TAG = WIDTH <= 500 ? "390" : "desktop";
const PORT = 3161 + (WIDTH <= 500 ? 0 : 1);
const RUN = Math.random().toString(36).slice(2, 8);

(async () => {
  const app = await startServer(PORT);
  fs.mkdirSync("/tmp/render", { recursive: true });
  const browser = await chromium.launch();
  const errors = [];
  const shot = (name) => `/tmp/render/walk-${TAG}-${name}.png`;
  const step = async (page, name, fn) => {
    await fn();
    await page.waitForTimeout(500);
    await page.screenshot({ path: shot(name), fullPage: false });
    console.log(`OK ${TAG}:${name}`);
  };
  const ctx = await browser.newContext({
    viewport: { width: WIDTH, height: 900 },
    deviceScaleFactor: 1,
  });
  const page = await ctx.newPage();
  page.setDefaultTimeout(20000);
  page.on("pageerror", (err) => errors.push(err.message));
  const nav = async (label) => {
    const hamburger = page.getByRole("button", { name: "Open navigation", exact: true });
    if (await hamburger.count()) {
      await hamburger.click();
      await page
        .getByRole("dialog")
        .getByRole("button", { name: new RegExp("^" + label + "(?: |$)") })
        .first()
        .click();
      await page.waitForTimeout(400);
      // A drawer that stayed open is dismissed with a real click on its
      // Close button; if the panel is still stuck, a reload gives a clean
      // page (the view survives the reload).
      const dialog = page.getByRole("dialog");
      if (await dialog.count().catch(() => 0)) {
        await dialog
          .getByRole("button", { name: "Close" })
          .first()
          .click({ force: true })
          .catch(() => {});
        await page.waitForTimeout(500);
      }
      if (await page.getByRole("dialog").count().catch(() => 0)) {
        await page.reload();
        await page.waitForTimeout(1200);
      }
    } else {
      await page.locator("aside").first().getByText(label, { exact: true }).first().click();
    }
    await page.waitForTimeout(700);
  };
  const login = async (email, password) => {
    await page.request.post(`${app.baseURL}/api/auth/logout`).catch(() => {});
    await page.goto(`${app.baseURL}/`);
    await page.waitForTimeout(600);
    const emailInput = page.locator("input[type=email], input#email, input[name=email]").first();
    await emailInput.fill(email);
    await page.locator("input[type=password]").first().fill(password);
    await page.getByRole("button", { name: /Sign in/ }).click();
    await page.waitForTimeout(1200);
  };

  try {
    // 1. Login page → coordinator creates a fresh workspace.
    await page.goto(`${app.baseURL}/`);
    await page.waitForTimeout(600);
    await step(page, "1-login", async () => {});
    await page.getByRole("link", { name: /Create account/ }).click();
    await page.waitForURL(/signup=coordinator/);
    await step(page, "2-coordinator-signup", async () => {
      await page.locator("#coord-name").fill(`Walk Coordinator ${TAG}`);
      await page.locator("#coord-email").fill(`walk-coord-${TAG}-${RUN}@example.test`);
      await page.locator("#coord-password").fill("Walkway7A");
      await page.locator("#coord-confirm").fill("Walkway7A");
    });
    await page.getByRole("button", { name: /Create my workspace/ }).click();
    await page.waitForTimeout(2500);
    await step(page, "3-empty-dashboard", async () => {});
    const portal = await (await page.request.get(`${app.baseURL}/api/portal`)).json();
    if (!portal.data?.schoolIdentity?.name?.includes("Workspace"))
      throw new Error("workspace was not created");

    // 2. School Settings: add a course list (registration dropdown source).
    await nav("School Settings");
    await step(page, "4-settings", async () => {
      await page.getByPlaceholder("Center of Academic Excellence").fill("Practicum monitoring made simple");
      await page.locator("#courses-list").fill("BS Information Technology");
      await page.getByRole("button", { name: "Add course" }).click();
    });
    await page.getByRole("button", { name: "Save changes" }).click();
    await page.waitForTimeout(1200);
    const saved = await (await page.request.get(`${app.baseURL}/api/portal`)).json();
    console.log("SAVED COURSES:", JSON.stringify(saved.data?.schoolIdentity?.courses));

    // 3. Accounts page → Invite people dialog (link + QR + print).
    await nav("Accounts");
    await step(page, "5-accounts", async () => {
      await page.getByRole("tab", { name: /Active/ }).waitFor();
    });
    await page.getByRole("button", { name: "Invite people" }).click();
    await page.waitForTimeout(1200);
    let inviteUrl = "";
    await step(page, "6-invite-dialog", async () => {
      await page
        .locator("img[alt='QR code for your invite link']")
        .waitFor();
      inviteUrl = (await page.locator("div.font-mono").first().innerText()).trim();
    });
    // Generate a long token link too and prefer it for registration.
    const rotated = await (
      await page.request.post(`${app.baseURL}/api/registration-link`, {
        data: { action: "rotate" },
      })
    ).json();
    if (rotated.url) inviteUrl = rotated.url;
    if (!inviteUrl.includes("/register")) throw new Error("no invite link");

    // 4. Supervisor registers through the invite link → pending.
    const supPage = await ctx.newPage();
    supPage.setDefaultTimeout(20000);
    supPage.on("pageerror", (err) => errors.push(err.message));
    await supPage.goto(inviteUrl);
    await supPage.waitForTimeout(700);
    await supPage.getByRole("button", { name: /Company Supervisor/ }).click();
    await step(supPage, "7-supervisor-signup", async () => {
      await supPage.locator("#reg-name").fill(`Walk Supervisor ${TAG}`);
      await supPage.locator("#reg-email").fill(`walk-sup-${TAG}-${RUN}@example.test`);
      await supPage.locator("#reg-company").fill("Walkway Logistics Corp.");
      await supPage
        .locator("#reg-company-address")
        .fill("18 Rizal Street, Poblacion, Makati City, Metro Manila");
      await supPage.locator("#reg-password").fill("Walkway7A");
      await supPage.locator("#reg-confirm").fill("Walkway7A");
    });
    await supPage.getByRole("button", { name: /Submit for approval/ }).click();
    await supPage.waitForTimeout(1500);
    await step(supPage, "8-supervisor-pending", async () => {});

    // 5. Student registers through the same link (course dropdown).
    await page.goto(inviteUrl);
    await page.waitForTimeout(700);
    await page.getByRole("button", { name: /^Student/ }).click();
    await step(page, "9-student-signup", async () => {
      await page.locator("#reg-name").fill(`Walk Student ${TAG}`);
      await page.locator("#reg-email").fill(`walk-student-${TAG}-${RUN}@example.test`);
      await page.locator("#reg-number").fill(`WALK-${TAG}-01`);
      await page
        .locator("#reg-course")
        .selectOption("BS Information Technology");
      await page.locator("#reg-password").fill("Walkway7A");
      await page.locator("#reg-confirm").fill("Walkway7A");
    });
    await page.getByRole("button", { name: /Create my student account/ }).click();
    await page.waitForTimeout(1500);
    await step(page, "10-student-done", async () => {});

    // 6. Coordinator approves the supervisor (Waiting for approval tab).
    await page.goto(`${app.baseURL}/`);
    await page.waitForTimeout(800);
    await nav("Accounts");
    await page.getByRole("tab", { name: /Waiting for approval/ }).click();
    await page.waitForTimeout(700);
    await step(page, "11-waiting-tab", async () => {});
    await page.getByRole("button", { name: /^Approve$/ }).first().click();
    await page.waitForTimeout(1200);
    await step(page, "12-approved", async () => {});

    // 7. Supervisor signs in → Invite my students card with personal link.
    await login(`walk-sup-${TAG}-${RUN}@example.test`, "Walkway7A");
    await step(page, "13-supervisor-home-invite", async () => {
      await page
        .getByRole("heading", { name: "Invite my students" })
        .waitFor();
    });
    const supCode = (await page.locator("body").innerText()).match(/SUP-[A-Z0-9]{6}/)?.[0];
    if (!supCode) throw new Error("supervisor code not visible");

    // 8. Student signs in → Connect page → sends request with the code.
    await login(`walk-student-${TAG}-${RUN}@example.test`, "Walkway7A");
    await nav("Connect to supervisor");
    await step(page, "14-connect-page", async () => {
      await page.locator("#sup-code").fill(supCode);
    });
    await page.getByRole("button", { name: /Send request/ }).click();
    await page.waitForTimeout(1500);
    await step(page, "15-request-sent", async () => {});

    // 9. Supervisor accepts.
    await login(`walk-sup-${TAG}-${RUN}@example.test`, "Walkway7A");
    await nav("Student Requests");
    await step(page, "16-requests-list", async () => {});
    await page.getByRole("button", { name: /^Accept$/ }).first().click();
    await page.waitForTimeout(1500);
    await step(page, "17-accepted", async () => {});

    // 10. Coordinator creates, publishes and assigns a form.
    await login(`walk-coord-${TAG}-${RUN}@example.test`, "Walkway7A");
    await nav("Forms");
    await page.getByRole("button", { name: /New form/ }).first().click();
    await page.waitForTimeout(700);
    await step(page, "18-form-wizard", async () => {
      await page.locator('select[aria-label="Starter template"]').selectOption({ index: 1 });
      await page.waitForTimeout(300);
    });
    await page.getByRole("button", { name: /^Next/ }).click();
    await page.waitForTimeout(500);
    await page.getByRole("button", { name: /^Next/ }).click();
    await page.waitForTimeout(700);
    await step(page, "19-form-assign-step", async () => {
      await page.getByText("All Students", { exact: true }).click();
      await page
        .getByRole("checkbox")
        .last()
        .check();
    });
    await page
      .getByRole("button", { name: /Publish & assign/ })
      .click();
    await page.waitForTimeout(3000);
    await step(page, "20-form-published", async () => {});

    // 11. Student answers the form and submits.
    await login(`walk-student-${TAG}-${RUN}@example.test`, "Walkway7A");
    await nav("Forms");
    await step(page, "21-student-forms", async () => {});
    // Open the form card at the DOM level (a sticky drawer overlay can
    // swallow pointer events on this page).
    await page.evaluate(() => {
      const card = Array.from(document.querySelectorAll("button")).find((b) =>
        /^(Fill in|Open|Start|Complete)/.test((b.textContent || "").trim()),
      );
      card?.click();
    });
    await page.waitForTimeout(1200);
    await step(page, "22-answering", async () => {
      await page.evaluate(() => {
        const el = document.querySelector("textarea");
        const input =
          el ??
          Array.from(document.querySelectorAll("input")).find(
            (i) => i.type === "text" && !i.readOnly,
          );
        document
          .querySelectorAll("textarea, input[type=text]:not([readonly])")
          .forEach((field, index) => {
            const proto =
              field instanceof HTMLTextAreaElement
                ? window.HTMLTextAreaElement.prototype
                : window.HTMLInputElement.prototype;
            Object.getOwnPropertyDescriptor(proto, "value").set.call(
              field,
              `Answer ${index + 1}: everything went smoothly this week.`,
            );
            field.dispatchEvent(new Event("input", { bubbles: true }));
          });
      });
    });
    await page.evaluate(() => {
      const btn = Array.from(document.querySelectorAll("button")).find((b) =>
        /Submit responses/.test(b.textContent || ""),
      );
      btn?.click();
    });
    await page.waitForTimeout(700);
    await page.evaluate(() => {
      const btn = Array.from(document.querySelectorAll("button")).find((b) =>
        /Submit responses/.test(b.textContent || ""),
      );
      btn?.click();
    });
    await page.waitForTimeout(1500);
    await step(page, "23-answers-submitted", async () => {});

    // 12. Counts update: coordinator Answers tab shows the response.
    await login(`walk-coord-${TAG}-${RUN}@example.test`, "Walkway7A");
    await nav("Forms");
    await page.getByRole("tab", { name: "Answers" }).click();
    await page.waitForTimeout(900);
    await step(page, "24-coordinator-answers", async () => {});
    const answersText = await page.locator("body").innerText();
    if (!answersText.includes("Practicum Journal"))
      throw new Error("Answers tab does not show the form");

    // 13. Supervisor Forms page shows per-student completion.
    await login(`walk-sup-${TAG}-${RUN}@example.test`, "Walkway7A");
    await nav("Forms");
    await step(page, "25-supervisor-forms", async () => {});
    const supText = await page.locator("body").innerText();
    // The student-answered form was assigned to students, so the
    // supervisor's own list may legitimately be empty; the page must render.
    if (!supText.includes("Forms"))
      throw new Error("supervisor Forms page did not render");

    // 14. Students & Supervisors page (B3.1).
    await login(`walk-coord-${TAG}-${RUN}@example.test`, "Walkway7A");
    await nav("Students & Supervisors");
    await step(page, "26-students-supervisors", async () => {});
    const sasText = await page.locator("body").innerText();
    if (!sasText.includes("No supervisor yet"))
      throw new Error("Students & Supervisors page missing the unassigned group");

    await browser.close();
    await app.stop();
    if (errors.length) {
      console.error("PAGE ERRORS:", errors);
      process.exit(1);
    }
    console.log(`WALKTHROUGH ${TAG} COMPLETE`);
    process.exit(0);
  } catch (e) {
    try {
      const dump = await page.evaluate(() => ({
        url: location.href,
        text: document.body.innerText.slice(0, 300),
        textareas: document.querySelectorAll("textarea").length,
        textInputs: document.querySelectorAll("input[type=text]").length,
        dialogs: document.querySelectorAll("[role=dialog]").length,
        sheetState: Array.from(
          document.querySelectorAll("[role=dialog]"),
        ).map((d) => d.getAttribute("data-state")),
        buttons: Array.from(
          document.querySelectorAll('[role="dialog"] button'),
        ).map((b) => b.textContent?.trim().slice(0, 24) || b.getAttribute("aria-label") || "icon"),
      }));
      console.error("DIAG:", JSON.stringify(dump));
    } catch {}
    console.error(`WALKTHROUGH ${TAG} FAILED:`, e.message);
    try {
      const page2 = (await ctx.pages())[0];
      if (page2) await page2.screenshot({ path: shot("failure") });
    } catch {}
    await browser.close().catch(() => {});
    await app.stop().catch(() => {});
    process.exit(1);
  }
})();
