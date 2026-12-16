import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

async function register(page: Page) {
  await page.goto("/register");
  await page.getByLabel("Email").fill(`e2e-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@example.com`);
  await page.getByLabel("Password").fill("password123");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByRole("heading", { name: "Your applications" })).toBeVisible();
}

async function startSampleAndAnalyse(page: Page) {
  await page.getByRole("button", { name: "Try sample application" }).click();
  await expect(page.getByLabel(/CV text/)).toHaveValue(/Jane Doe/);
  await expect(page.getByText("Privacy and processing")).toBeVisible();
  await page.getByRole("button", { name: "Confirm and analyse" }).click();
  await expect(page.getByRole("heading", { name: /Improve the CV together/ })).toBeVisible();
}

const card = (page: Page, n: number) => page.getByRole("article", { name: new RegExp(`^Suggestion ${n}\\b`) });

test("study tasks T1–T5: sample flow from inputs to interview feedback, persistence and deletion", async ({ page }) => {
  // T1: register and add CV + advert (sample).
  await register(page);
  await expect(page.getByRole("heading", { name: "How is this different from a general chatbot?" })).toBeVisible();
  await startSampleAndAnalyse(page);
  await expect(page.getByText("Mock mode — no external AI calls")).toBeVisible();

  // T2: accept one, reject one, edit + approve one, open Why?
  await card(page, 1).getByRole("button", { name: "Accept" }).click();
  await expect(card(page, 1).getByText("Accepted", { exact: true })).toBeVisible();
  await card(page, 2).getByRole("button", { name: "Reject" }).click();
  await expect(card(page, 2).getByText("Rejected — original kept")).toBeVisible();
  await card(page, 3).getByRole("button", { name: "Edit" }).click();
  await card(page, 3).getByLabel("Edit the suggested text").fill("Finished a tutorial series on computer vision with OpenCV");
  await card(page, 3).getByRole("button", { name: "Save draft (not approved)" }).click();
  await expect(card(page, 3).getByText("Draft saved — not approved")).toBeVisible();
  await card(page, 3).getByRole("button", { name: "Approve edited text" }).click();
  await expect(card(page, 3).getByText(/Accepted \(your edit\)/)).toBeVisible();
  await card(page, 1).getByRole("button", { name: "Why?" }).click();
  await expect(card(page, 1).getByText("Evidence from your CV")).toBeVisible();
  await expect(page.getByText("2 accepted")).toBeVisible();

  // T3: hiring stages with inline source classifications.
  await page.getByRole("button", { name: /How this company hires/ }).click();
  await page.getByRole("button", { name: "Show hiring process" }).click();
  await expect(page.getByRole("heading", { name: /Stage 1: Online application/ })).toBeVisible();
  await expect(page.getByText("Official", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("Anecdotal", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("Date unknown").first()).toBeVisible();
  await expect(page.getByText("Illustrative / mock — not verified").first()).toBeVisible();

  // T4: choose a development activity compatible with exams.
  await page.getByRole("button", { name: /Fill the gaps/ }).click();
  await expect(page.getByLabel(/I have exams/)).toBeChecked();
  await page.getByRole("button", { name: "Find development options" }).click();
  const cpp = page.getByRole("article", { name: "Experience with C++" });
  await cpp.getByRole("checkbox", { name: /Short self-paced introduction/ }).check();
  await expect(cpp.getByText("Added to your preparation checklist.")).toBeVisible();

  // T5: application pack + one interview loop.
  await page.getByRole("button", { name: /Ready to apply/ }).click();
  await page.getByRole("button", { name: "Create cover letter draft" }).click();
  const letter = page.getByLabel("Your cover letter (editable)");
  await expect(letter).toHaveValue(/Dear Hiring Team at Example Robotics Ltd/);
  await letter.fill("Dear Hiring Team,\n\nMy own edited letter.");
  await page.getByRole("button", { name: "Save letter" }).click();
  await expect(page.getByRole("link", { name: /Download letter/ })).toBeVisible();
  await expect(page.locator('[aria-labelledby="checklist-heading"]').getByText(/Start: Short self-paced introduction to C\+\+/)).toBeVisible();

  // Reminders: no deadline in the sample, so the calendar file needs a picked item.
  const reminders = page.locator('[aria-labelledby="reminders-heading"]');
  await expect(reminders.getByText("No deadline set.")).toBeVisible();
  const ics = reminders.getByRole("button", { name: "Download calendar file (.ics)" });
  await expect(ics).toBeDisabled();
  await reminders.getByRole("checkbox", { name: /Start: Short self-paced introduction/ }).check();
  const calendar = page.waitForEvent("download");
  await ics.click();
  const icsText = readFileSync(await (await calendar).path(), "utf8");
  expect(icsText).toMatch(/^BEGIN:VCALENDAR/);
  expect(icsText).toContain("SUMMARY:Start: Short self-paced introduction to C++");

  const download = page.waitForEvent("download");
  await page.getByRole("link", { name: "Approved CV (Word .docx)" }).click();
  const file = await (await download).path();
  expect(readFileSync(file).subarray(0, 2).toString()).toBe("PK");
  const url = new URL(page.url());
  const txt = await (await page.request.get(`/api/applications${url.pathname.replace("/applications", "")}/export?type=cv-txt`)).text();
  expect(txt).toContain("Developed a group project using Python");
  expect(txt).toContain("I was part of a team of four"); // rejected → original kept
  expect(txt).toContain("Finished a tutorial series"); // approved edit

  await page.getByRole("button", { name: "Get a practice question" }).click();
  await page.getByLabel("Your answer").fill("During my final-year project we needed a working robot arm. My role was the controller. I wrote and tested the code. As a result it worked.");
  await page.getByRole("button", { name: "Get feedback" }).click();
  await expect(page.getByText("STAR structure", { exact: true })).toBeVisible();

  // Chat is contextual and cannot change state.
  await page.getByLabel("Message the assistant").fill("What's my progress?");
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(page.getByText(/0 pending, 2 accepted and 1 rejected/)).toBeVisible();

  // Navigate back, then reload: decisions and letter persist.
  await page.getByRole("button", { name: "← Previous step" }).click();
  await page.getByRole("button", { name: /Improve the CV together/ }).click();
  await expect(card(page, 2).getByText("Rejected — original kept")).toBeVisible();
  await page.reload();
  await expect(card(page, 1).getByText("Accepted", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: /Ready to apply/ }).click();
  await expect(page.getByLabel("Your cover letter (editable)")).toHaveValue(/My own edited letter/);

  // Delete the application.
  await page.getByRole("link", { name: "← All applications" }).click();
  await page.getByRole("button", { name: /^Delete Graduate Robotics Engineer/ }).click();
  await page.getByRole("button", { name: "Yes, delete" }).click();
  await expect(page.getByText("Application and all its data deleted.")).toBeVisible();
  await expect(page.getByText("No saved applications yet.")).toBeVisible();
});

test("keyboard and accessibility smoke checks", async ({ page }) => {
  await register(page);
  await startSampleAndAnalyse(page);
  // Skip link is the first tab stop on a fresh page load.
  await page.reload();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Skip to main content" })).toBeFocused();
  // Step navigation is operable with the keyboard.
  await page.getByRole("button", { name: /How this company hires/ }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: /How this company hires/ })).toBeFocused();
  // Every button has an accessible name.
  const unnamed = await page.getByRole("button").evaluateAll((els) => els.filter((e) => !(e.getAttribute("aria-label") || e.textContent?.trim())).length);
  expect(unnamed).toBe(0);
});

test("small-screen layout has no horizontal overflow", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await register(page);
  await startSampleAndAnalyse(page);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  await expect(card(page, 1).getByRole("button", { name: "Accept" })).toBeVisible();
});
