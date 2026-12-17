import path from "node:path"
import process from "node:process"
import { fileURLToPath } from "node:url"
import { chromium, type Browser, type Locator, type Page } from "playwright-core"
import { build, preview, type PreviewServer } from "vite"
import { afterAll, beforeAll, describe, expect, it } from "vitest"

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)))

let server: PreviewServer
let browser: Browser
let base: string

beforeAll(async () => {
	const outDir = path.join(root, "node_modules", ".workspace-dist")

	await build({
		root,
		configFile: path.join(root, "vite.config.ts"),
		logLevel: "warn",
		build: { outDir, emptyOutDir: true }
	})
	server = await preview({ root, configFile: path.join(root, "vite.config.ts"), logLevel: "warn", build: { outDir } })
	base = server.resolvedUrls?.local[0] ?? ""

	const named = process.env.TABULA_BROWSER
	const channel = named === "chromium" ? undefined : (named ?? (process.env.CI ? undefined : "msedge"))

	browser = await chromium.launch({ channel, headless: true })
})

afterAll(async () => {
	await browser?.close()
	await new Promise<void>(resolve => server?.httpServer.close(() => resolve()) ?? resolve())
})

async function withPage(
	query: string,
	test: (page: Page) => Promise<void>,
	viewport = { width: 1500, height: 900 }
): Promise<void> {
	const context = await browser.newContext({ viewport })
	const page = await context.newPage()
	const errors: string[] = []

	page.on("pageerror", error => errors.push(String(error)))
	page.on("console", message => {
		if (message.type() === "error" || message.type() === "warning") {
			errors.push(message.text())
		}
	})

	try {
		await page.goto(`${base}?workspace=1${query}`)
		await page.waitForFunction(() => window.__workspace !== undefined)
		await page.locator(".tabula-grid-row").first().waitFor()
		await test(page)
		expect(errors).toEqual([])
	} finally {
		await context.close()
	}
}

const CODE = 0
const UNIT = 2
const ACCOUNT = 3
const ACCOUNT_NAME = 4
const COST = 5
const EURO = 6
const BARCODE = 7

function cell(page: Page, row: number, col: number): Locator {
	return page.locator(`.tabula-grid-row[data-row="${row}"] .tabula-grid-cell[aria-colindex="${col + 1}"]`)
}

/** Once nothing on the page moves any more: the lines that left a list are gone too. */
async function still(page: Page): Promise<void> {
	await page.waitForFunction(
		() =>
			document.querySelector(".tabula-line-leave-active, .tabula-all-leave-active") === null &&
			document.getAnimations().every(each => each.playState !== "running")
	)
}

/** A press on the arrow at the right of a cell picked from a list. */
async function pressArrow(page: Page, row: number, col: number): Promise<void> {
	const box = await cell(page, row, col).boundingBox()

	await page.mouse.click((box?.x ?? 0) + (box?.width ?? 0) - 8, (box?.y ?? 0) + (box?.height ?? 0) / 2)
}

const list = (page: Page): Locator => page.locator(".tabula-grid-list li")
const picker = (page: Page): Locator => page.locator(".tabula-grid-picker")
const header = (page: Page, col: number): Locator => page.locator(`.tabula-grid-th[aria-colindex="${col + 1}"]`)
const texts = (page: Page, col: number, rows: number): Promise<string[]> =>
	Promise.all(
		Array.from({ length: rows }, async (_, row) => ((await cell(page, row, col).textContent()) ?? "").trim())
	)
const valueAt = (page: Page, row: number, field: string) =>
	page.evaluate(
		([at, key]) => {
			const sheet = window.__workspace?.sheet()

			return sheet?.store.get(sheet.store.rowIdAt(at as number) ?? "", key as string)
		},
		[row, field] as const
	)
const notices = (page: Page) => page.evaluate(() => window.__workspace?.notices() ?? [])
const tool = (page: Page, name: string): Locator =>
	page.locator(`button[data-tool="${name}"], [data-tool="${name}"] .tabula-tool-button`)
const counts = (page: Page) => page.evaluate(() => ({ ...window.__workspace?.sheet()?.counts }))

describe("a cell picked from a list", () => {
	it("opens its options from the arrow, and is left as it was when nothing is picked", async () => {
		await withPage("", async page => {
			await pressArrow(page, 0, UNIT)
			await expect.poll(() => list(page).allTextContents()).toHaveLength(3)

			await page.keyboard.press("Escape")
			await page.keyboard.press("Escape")
			await cell(page, 2, CODE).click()
			expect(await cell(page, 0, UNIT).textContent()).toContain("ADET")
			expect(await page.evaluate(() => window.__workspace?.sheet()?.history.canUndo)).toBe(false)

			await pressArrow(page, 0, UNIT)
			await list(page).filter({ hasText: "KUTU" }).click()
			await expect.poll(() => cell(page, 0, UNIT).textContent()).toContain("KUTU")
		})
	})

	it("lists a lookup's first records before anything is typed, and what they fill goes with the one picked", async () => {
		await withPage("", async page => {
			await pressArrow(page, 3, ACCOUNT)
			await expect.poll(() => list(page).count()).toBeGreaterThan(4)
			await page.keyboard.type("005")
			await expect.poll(() => list(page).count()).toBe(1)
			await page.keyboard.press("Enter")
			await expect.poll(() => cell(page, 3, ACCOUNT).textContent()).toContain("150.01.005")
			expect(await cell(page, 3, ACCOUNT_NAME).textContent()).toContain("Hesap 5")
		})
	})

	it("shows a hand over the arrow only", async () => {
		await withPage("", async page => {
			const box = await cell(page, 0, UNIT).boundingBox()
			const cursor = () => page.locator(".tabula-grid-body").evaluate(element => getComputedStyle(element).cursor)

			await page.mouse.move((box?.x ?? 0) + (box?.width ?? 0) - 8, (box?.y ?? 0) + 12)
			await expect.poll(cursor).toBe("pointer")
			await page.mouse.move((box?.x ?? 0) + 8, (box?.y ?? 0) + 12)
			await expect.poll(cursor).not.toBe("pointer")
		})
	})
})

describe("the workspace", () => {
	it("starts with a file's names matched to records, as no change of the user's", async () => {
		await withPage("", async page => {
			const asked = await page.evaluate(() => window.__workspace?.asked.resolve)

			// Forty rows name two accounts: one request of two names.
			expect(asked).toEqual([2])
			await expect.poll(() => counts(page)).toMatchObject({ rows: 40, changed: 0, errorRows: 11 })
			expect(await cell(page, 1, ACCOUNT).getAttribute("class")).toContain("is-error")
		})
	})

	it("counts what is to be sent apart from what else is wrong", async () => {
		await withPage("", async page => {
			await cell(page, 0, EURO).click()
			await page.keyboard.type("12,5")
			await page.keyboard.press("Enter")
			await expect.poll(() => counts(page)).toMatchObject({ changed: 1, errorRows: 11, changedErrorRows: 0 })

			await page.locator('[data-rows="changed"]').click()
			await expect.poll(() => page.locator(".tabula-grid-row").count()).toBe(1)
			await page.locator('[data-rows="all"]').click()
			await expect.poll(() => page.locator(".tabula-grid-row").count()).toBeGreaterThan(10)
		})
	})

	it("offers a value put in a required column to the rest of its empty cells", async () => {
		await withPage("", async page => {
			await pressArrow(page, 3, ACCOUNT)
			await list(page).first().click()

			const offer = page.locator(".tabula-workspace-offer")

			await offer.waitFor()
			expect(await offer.textContent()).toContain("9 boş hücre")
			await offer.locator(".is-main").click()
			await expect.poll(() => counts(page)).toMatchObject({ changed: 10, errorRows: 1 })
			expect(await cell(page, 7, ACCOUNT_NAME).textContent()).toContain("Hesap 1")

			await page.keyboard.press("Control+z")
			await expect.poll(() => counts(page)).toMatchObject({ changed: 1 })
		})
	})

	it("marks cells from the tools, and shows what the cells selected have", async () => {
		await withPage("", async page => {
			await cell(page, 0, CODE).click()
			await tool(page, "bold").click()
			await expect.poll(() => tool(page, "bold").getAttribute("aria-pressed")).toBe("true")
			await tool(page, "fill").click()
			await page.locator('.tabula-tool-menu [data-key="yellow"]').click()
			await expect.poll(() => page.evaluate(() => window.__workspace?.sheet()?.marks.size)).toBe(1)

			await cell(page, 1, CODE).click()
			await expect.poll(() => tool(page, "bold").getAttribute("aria-pressed")).toBe("false")
		})
	})

	it("raises the numbers selected by a percentage typed in the tools", async () => {
		await withPage("", async page => {
			await cell(page, 0, EURO).click()
			await cell(page, 2, EURO).click({ modifiers: ["Shift"] })
			await tool(page, "bulk").click()
			await page.locator('.tabula-tool-menu [data-key="percent"]').click()
			await page.keyboard.type("yüz")
			await page.keyboard.press("Enter")
			expect(await page.locator(".tabula-tool-form p").getAttribute("class")).toContain("is-wrong")
			await page.locator(".tabula-tool-form input").fill("10")
			await page.keyboard.press("Enter")
			await expect.poll(() => cell(page, 2, EURO).textContent()).toContain("11,000")
			expect(await page.evaluate(() => window.__workspace?.notices())).toContain("3 hücre değişti.")
		})
	})

	it("hides and pins a column, and shows fewer decimals", async () => {
		await withPage("", async page => {
			await tool(page, "columns").click()
			await page.locator(".tabula-tool-columns li").nth(1).locator("input").click()
			await page.locator(".tabula-tool-columns li").nth(0).locator(".tabula-tool-pin").click()
			await page.keyboard.press("Escape")
			await expect
				.poll(() => page.locator(".tabula-grid-th").allTextContents())
				.not.toContain(expect.stringContaining("Ürün açıklaması"))
			expect(await page.locator(".tabula-grid-pinned .tabula-grid-cell").first().textContent()).toContain(
				"URN-1001"
			)

			await page.locator(".tabula-grid-cell", { hasText: "10,000" }).first().click()
			await tool(page, "fewer").click()
			await expect.poll(() => page.locator(".tabula-grid-cell", { hasText: "10,00" }).count()).toBeGreaterThan(0)
		})
	})

	it("keeps each tab's sheet as it was left, and marks the one changed", async () => {
		await withPage("", async page => {
			await cell(page, 0, EURO).click()
			await page.keyboard.type("99")
			await page.keyboard.press("Enter")
			await page.locator('[data-tab="2"]').click()
			await expect.poll(() => cell(page, 0, CODE).textContent()).toContain("URN-2001")
			await expect.poll(() => page.locator('[data-tab="1"] .tabula-tabs-changed').count()).toBe(1)
			await page.locator('[data-tab="1"]').click()
			await expect.poll(() => cell(page, 0, EURO).textContent()).toContain("99")
			// The tabs are the host's files: nothing to add or rename.
			expect(await page.locator(".tabula-tabs-add").count()).toBe(0)
		})
	})

	it("says so when a number has more decimals than its field takes", async () => {
		await withPage("", async page => {
			await cell(page, 0, COST).click()
			await page.keyboard.type("1,12345")
			await page.keyboard.press("Enter")
			await expect.poll(() => cell(page, 0, COST).getAttribute("title")).toContain("En fazla 3 ondalık")
		})
	})

	it("starts blank, and counts what is typed as there to send", async () => {
		await withPage("&rows=0", async page => {
			await cell(page, 0, CODE).click()
			await page.keyboard.type("YENI-1")
			await page.keyboard.press("Enter")
			await expect.poll(() => counts(page)).toMatchObject({ rows: 1, changed: 1, changedErrorRows: 1 })
		})
	})

	it("draws itself for a phone: the issues in a bar, no panel, nothing past the edge", async () => {
		await withPage(
			"",
			async page => {
				await expect.poll(() => page.locator(".tabula-issues.is-sheet").count()).toBe(1)
				expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
			},
			{ width: 375, height: 760 }
		)
	})
})

describe("a dialog that holds fixed elements itself", () => {
	it("opens the menus where they were asked for", async () => {
		await withPage("&dialog=1", async page => {
			const box = await cell(page, 4, CODE).boundingBox()
			const x = Math.round((box?.x ?? 0) + 30)
			const y = Math.round((box?.y ?? 0) + 10)

			await page.mouse.click(x, y, { button: "right" })

			// Polled: the menu drops in from a few pixels above.
			await expect
				.poll(async () => {
					const menu = await page.locator(".tabula-grid-context").boundingBox()

					return Math.max(Math.abs((menu?.x ?? 0) - x), Math.abs((menu?.y ?? 0) - y))
				})
				.toBeLessThanOrEqual(1)
			await page.keyboard.press("Escape")

			await tool(page, "bulk").click()

			const button = await tool(page, "bulk").boundingBox()

			await expect
				.poll(async () =>
					Math.abs(((await page.locator(".tabula-tool-menu").boundingBox())?.x ?? 0) - (button?.x ?? 0))
				)
				.toBeLessThanOrEqual(1)
		})
	})
})

describe("the list opened on a cell", () => {
	it("has a box to search in, ticks what the cell holds, and brings more as it is scrolled", async () => {
		await withPage("", async page => {
			await pressArrow(page, 0, ACCOUNT)
			await expect.poll(() => list(page).filter({ hasText: "150.01." }).count()).toBe(20)
			await expect(picker(page).locator(".tabula-grid-picker-search input").boundingBox()).resolves.toMatchObject(
				{
					height: 28
				}
			)
			expect(await picker(page).locator(".is-current").count()).toBe(1)
			expect(await list(page).first().locator(".is-current").count()).toBe(1)
			// The cell keeps its value in sight while another is looked for.
			expect(await cell(page, 0, ACCOUNT).textContent()).toContain("150.01.001")

			await page.locator(".tabula-grid-list").evaluate(element => element.scrollTo(0, element.scrollHeight))
			await expect.poll(() => list(page).filter({ hasText: "150.01." }).count()).toBe(40)

			await page.keyboard.type("Hesap 1")
			await expect.poll(() => list(page).filter({ hasText: "150.01." }).count()).toBe(11)
			await picker(page).locator(".tabula-clear").click()
			await expect.poll(() => list(page).filter({ hasText: "150.01." }).count()).toBe(20)
			// Emptied, the box still has the keyboard.
			await page.keyboard.type("Hesap 12")
			await expect.poll(() => list(page).count()).toBe(1)
			await page.keyboard.press("Enter")
			await expect.poll(() => valueAt(page, 0, "account")).toMatchObject({ label: "150.01.012" })
			expect(await valueAt(page, 0, "accountName")).toBe("Hesap 12")
		})
	})

	it("stays inside the grid however low it is, and scrolls instead", async () => {
		await withPage(
			"",
			async page => {
				await pressArrow(page, 3, ACCOUNT)
				await expect.poll(() => list(page).count()).toBeGreaterThan(4)
				await expect
					.poll(async () => {
						const grid = await page.locator(".tabula-grid").boundingBox()
						const box = await picker(page).boundingBox()

						return (box?.y ?? 0) + (box?.height ?? 0) <= (grid?.y ?? 0) + (grid?.height ?? 0)
					})
					.toBe(true)
			},
			{ width: 1200, height: 480 }
		)
	})

	it("goes with its cell as the sheet is scrolled, and closes once the cell is out of sight", async () => {
		await withPage("", async page => {
			const scroll = (by: number) =>
				page.locator(".tabula-grid-scroller").evaluate((element, top) => element.scrollTo({ top }), by)
			const under = async () => {
				const box = await picker(page).boundingBox()
				const of = await cell(page, 1, ACCOUNT).boundingBox()

				return Math.abs((box?.y ?? 0) - (of?.y ?? 0) - (of?.height ?? 0))
			}

			await pressArrow(page, 1, ACCOUNT)
			await expect.poll(() => list(page).count()).toBeGreaterThan(4)
			await scroll(20)
			await expect.poll(under).toBeLessThanOrEqual(2)

			await scroll(400)
			await expect.poll(() => picker(page).count()).toBe(0)
			expect(await counts(page)).toMatchObject({ changed: 0 })

			// The keyboard is the sheet's again, at the cell the list was opened on.
			await page.keyboard.press("ArrowDown")
			await page.keyboard.press("Alt+ArrowDown")
			await expect.poll(() => picker(page).count()).toBe(1)
			await expect
				.poll(() => page.locator(".tabula-grid-scroller").evaluate(element => element.scrollTop))
				.toBeLessThan(90)
		})
	})

	it("hides what is listed for a cell typed into while that cell is out of sight", async () => {
		await withPage("", async page => {
			await cell(page, 1, ACCOUNT).click()
			await page.keyboard.type("150.01.00")
			await expect.poll(() => list(page).count()).toBeGreaterThan(4)

			const scroller = page.locator(".tabula-grid-scroller")
			const shown = () => picker(page).evaluate(element => getComputedStyle(element).opacity)

			await scroller.evaluate(element => element.scrollTo({ top: 400 }))
			await expect.poll(shown).toBe("0")
			await scroller.evaluate(element => element.scrollTo({ top: 0 }))
			await expect.poll(shown).toBe("1")
			// What was typed is still there.
			expect(await page.locator(".tabula-grid-input.is-editing").inputValue()).toBe("150.01.00")
		})
	})

	it("writes nothing of what was looked for when it is left", async () => {
		await withPage("", async page => {
			await pressArrow(page, 3, ACCOUNT)
			await page.keyboard.type("olmayan")
			await expect.poll(() => list(page).allTextContents()).toEqual(["Eşleşen kayıt yok"])
			await page.keyboard.press("Enter")
			expect(await picker(page).count()).toBe(1)
			await cell(page, 16, CODE).click()
			await expect.poll(() => picker(page).count()).toBe(0)
			expect(await valueAt(page, 3, "account")).toBeNull()
			expect(await counts(page)).toMatchObject({ changed: 0 })
		})
	})

	it("empties the cell from its foot", async () => {
		await withPage("", async page => {
			await pressArrow(page, 0, ACCOUNT)
			await picker(page).getByRole("button", { name: "Hücreyi boşalt" }).click()
			await expect.poll(() => valueAt(page, 0, "account")).toBeNull()
			await expect.poll(() => picker(page).count()).toBe(0)
			// Nothing to empty in an empty cell.
			await pressArrow(page, 0, ACCOUNT)
			await expect.poll(() => list(page).count()).toBeGreaterThan(4)
			expect(await picker(page).getByRole("button", { name: "Hücreyi boşalt" }).count()).toBe(0)
		})
	})

	it("shows no box over a few options until something is typed, and picks by the keys", async () => {
		await withPage("", async page => {
			await pressArrow(page, 1, UNIT)
			await expect.poll(() => list(page).count()).toBe(3)
			await expect(picker(page).locator(".tabula-grid-picker-search").boundingBox()).resolves.toMatchObject({
				height: 0
			})
			await page.keyboard.press("ArrowDown")
			await page.keyboard.press("Enter")
			await expect.poll(() => valueAt(page, 1, "unit")).toBe("KG")
		})
	})

	it("says in the header where the values come from", async () => {
		await withPage("", async page => {
			expect(await header(page, ACCOUNT).getAttribute("title")).toContain("Kaynak: Hesap planı · 2.240 kayıt")
			expect(await header(page, ACCOUNT).locator(".tabula-grid-th-source").count()).toBe(1)
			expect(await header(page, CODE).locator(".tabula-grid-th-source").count()).toBe(0)
		})
	})
})

describe("filling a column", () => {
	it("keeps the cell typed into in sight when its whole column is selected", async () => {
		await withPage("", async page => {
			await header(page, BARCODE).click()
			await page.keyboard.type("=A")
			await expect.poll(() => page.locator(".tabula-grid-input.is-editing").isVisible()).toBe(true)
			expect(await cell(page, 0, CODE).isVisible()).toBe(true)
			expect(await page.locator(".tabula-grid-scroller").evaluate(element => element.scrollTop)).toBe(0)

			await page.keyboard.press("Control+Enter")
			await expect.poll(() => texts(page, BARCODE, 3)).toEqual(["URN-1001", "URN-1002", "URN-1003"])
			await expect.poll(() => page.locator(".tabula-grid-entry-notice").textContent()).toContain("40 hücreye")
			// Taken back, there is nothing left for the notice to take back.
			await page.keyboard.press("Control+z")
			await expect.poll(() => page.locator(".tabula-grid-entry-notice").count()).toBe(0)
			expect(await valueAt(page, 0, "barcode")).toBeNull()
		})
	})

	it("fills the empty cells from another column, showing them first", async () => {
		await withPage("", async page => {
			await cell(page, 0, BARCODE).click()
			await tool(page, "bulk").click()
			await page.locator('[data-key="fillColumn"]').click()

			const panel = page.locator(".tabula-fill")

			await expect.poll(() => panel.locator(".tabula-fill-target").inputValue()).toBe("barcode")
			await panel.locator(".tabula-fill-from").selectOption("code")
			expect(await panel.locator('[data-scope="empty"]').textContent()).toContain("32")
			await expect.poll(() => cell(page, 0, BARCODE).getAttribute("class")).toContain("is-preview")
			expect(await texts(page, BARCODE, 2)).toEqual(["URN-1001", "869-11"])
			// Shown, not written.
			expect(await valueAt(page, 0, "barcode")).toBeNull()
			expect(await panel.locator(".tabula-fill-says").textContent()).toContain("Aynı değer iki satırda geçmiyor")
			await expect.poll(() => panel.locator(".tabula-fill-says").textContent()).toContain("Sistemde çakışma yok")

			await panel.getByRole("button", { name: "32 hücreyi doldur" }).click()
			await expect.poll(() => valueAt(page, 0, "barcode")).toBe("URN-1001")
			expect(await valueAt(page, 1, "barcode")).toBe("869-11")
			await expect.poll(() => panel.count()).toBe(0)
			expect(await cell(page, 0, BARCODE).getAttribute("class")).not.toContain("is-preview")
			expect(await notices(page)).toContain("32 hücre dolduruldu.")

			await page.keyboard.press("Control+z")
			await expect.poll(() => valueAt(page, 0, "barcode")).toBeNull()
			await expect.poll(() => counts(page)).toMatchObject({ changed: 0 })
		})
	})

	it("counts on from a first value, and says when a value would repeat or is taken", async () => {
		await withPage("", async page => {
			await cell(page, 0, BARCODE).click()
			await page.mouse.click(0, 0)
			await cell(page, 0, BARCODE).click({ button: "right" })
			await page.locator('[data-key="tabula:fillColumn"]').click()

			const panel = page.locator(".tabula-fill")

			await panel.locator('[data-source="series"]').click()
			await panel.getByRole("textbox").fill("BRK-009")
			await expect.poll(() => texts(page, BARCODE, 3)).toEqual(["BRK-009", "869-11", "BRK-010"])

			await panel.locator('[data-source="value"]').click()
			await panel.getByRole("textbox").fill("869-TAKEN")
			await expect.poll(() => panel.locator(".tabula-fill-says").textContent()).toContain("32 satırda aynı değer")
			await expect
				.poll(() => panel.locator(".tabula-fill-says").textContent())
				.toContain("başka bir üründe kullanılıyor")

			await panel.locator('[data-source="formula"]').click()
			await panel.getByRole("textbox").fill("=[Olmayan]")
			await expect.poll(() => panel.locator("small.is-wrong").textContent()).toContain("Olmayan")

			await page.keyboard.press("Escape")
			await expect.poll(() => panel.count()).toBe(0)
			expect(await counts(page)).toMatchObject({ changed: 0 })
		})
	})

	it("keeps the help of a formula by its cell, and out of sight with it", async () => {
		await withPage("", async page => {
			await cell(page, 2, COST).click()
			await page.keyboard.type("=EU")

			const help = page.locator(".tabula-grid-entry-result")
			const scroller = page.locator(".tabula-grid-scroller")

			await expect.poll(() => help.count()).toBe(1)

			const before = (await help.boundingBox())?.y ?? 0

			await scroller.evaluate(element => element.scrollTo({ top: 30 }))
			await expect.poll(async () => Math.round(before - ((await help.boundingBox())?.y ?? 0))).toBe(30)
			await scroller.evaluate(element => element.scrollTo({ top: 400 }))
			await expect.poll(() => help.count()).toBe(0)
			await scroller.evaluate(element => element.scrollTo({ top: 0 }))
			await expect.poll(() => help.count()).toBe(1)
		})
	})

	it("adds no rows to a sheet over a list of records, and takes in what others changed", async () => {
		await withPage("&fixed=1", async page => {
			const size = () => page.evaluate(() => window.__workspace?.sheet()?.store.size ?? 0)
			const before = await size()

			expect(await page.locator(".tabula-grid-new-row").count()).toBe(0)

			// Neither Enter on the last row, nor the keys, nor the menu.
			await cell(page, 0, CODE).click()
			await page.keyboard.press("Control+End")
			await page.keyboard.press("Enter")
			await page.keyboard.press("Shift+Space")
			await page.keyboard.press("Control+NumpadAdd")
			expect(await size()).toBe(before)
			await cell(page, before - 1, CODE).click({ button: "right" })
			await page.locator(".tabula-grid-menu").getByText("Satırlar").first().hover()
			await expect.poll(() => page.locator(".tabula-grid-menu").last().innerText()).toContain("Satırı sil")
			expect(await page.locator(".tabula-grid-menu").last().innerText()).not.toContain("satır ekle")
			await page.keyboard.press("Escape")
			await page.keyboard.press("Escape")

			// What another user changed comes in as no change of this one's; what both did stays theirs.
			const refreshed = await page.evaluate(async () => {
				const sheet = window.__workspace!.sheet()!
				const [one, two] = sheet.store.rowIds()

				sheet.store.setCell(one!, "cost", "11")

				const rows = [one!, two!].map(rowId => ({
					rowId,
					values: { ...sheet.store.values(rowId), cost: "99" }
				}))
				const { updated, clashes } = await sheet.refresh(rows)

				return {
					updated,
					clashes: clashes.map(clash => [clash.mine, clash.theirs]),
					changed: sheet.counts.changed
				}
			})

			expect(refreshed).toEqual({ updated: 1, clashes: [["11", "99"]], changed: 1 })
			await page.locator(".tabula-grid-scroller").evaluate(element => element.scrollTo(0, 0))
			await expect.poll(() => cell(page, 1, COST).textContent()).toContain("99")
		})
	})

	it("offers a formula typed into one cell to the rest of its column", async () => {
		await withPage("", async page => {
			await cell(page, 0, BARCODE).click()
			await page.keyboard.type("=A")
			// The first takes the column suggested, the second writes.
			await page.keyboard.press("Enter")
			await page.keyboard.press("Enter")

			const offer = page.locator(".tabula-workspace-offer")

			await expect
				.poll(() => offer.textContent())
				.toContain("=[Ürün kodu] bu satıra yazıldı. “Barkod” sütununda 39 satır daha var.")
			await offer.getByRole("button", { name: "Boş olan 31 satıra yaz" }).click()
			await expect.poll(() => texts(page, BARCODE, 3)).toEqual(["URN-1001", "869-11", "URN-1003"])
			await expect.poll(() => offer.count()).toBe(0)
		})
	})

	it("fills a phone's screen, and nothing runs past its edge", async () => {
		await withPage(
			"",
			async page => {
				await cell(page, 0, CODE).click({ button: "right" })
				await page.locator('[data-key="tabula:fillColumn"]').click()
				await expect.poll(async () => (await page.locator(".tabula-fill").boundingBox())?.width).toBe(375)
				expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
			},
			{ width: 375, height: 760 }
		)
	})
})

describe("what the application finds", () => {
	it("marks a value the backend says is taken, until it is changed", async () => {
		await withPage("", async page => {
			await cell(page, 0, BARCODE).click()
			await page.keyboard.type("869-TAKEN")
			await page.keyboard.press("Enter")
			await expect
				.poll(() => cell(page, 0, BARCODE).getAttribute("title"))
				.toContain("Bu barkod başka bir üründe kullanılıyor.")
			await expect.poll(() => counts(page)).toMatchObject({ changed: 1, changedErrorRows: 1, checking: 0 })
			expect(
				await page.evaluate(() => [
					window.__workspace?.sheet()?.rowsToSend().length,
					window.__workspace?.sheet()?.rowsToSend(false, true).length
				])
			).toEqual([1, 0])

			await cell(page, 0, BARCODE).click()
			await page.keyboard.type("869-FREE")
			await page.keyboard.press("Enter")
			await expect.poll(() => counts(page)).toMatchObject({ changedErrorRows: 0, checking: 0 })
		})
	})

	it("lists what an import answered with the sheet's own issues", async () => {
		await withPage("", async page => {
			await page.evaluate(() => {
				const sheet = window.__workspace?.sheet()

				sheet?.issues.report("import", [{ rowId: sheet.store.rowIdAt(4) ?? "", message: "Satır alınamadı." }])
			})
			await page.locator(".tabula-workspace-issues").click()
			await expect.poll(() => page.locator(".tabula-issues").textContent()).toContain("Satır alınamadı.")
			await expect.poll(() => counts(page)).toMatchObject({ errors: 12 })
		})
	})
})

describe("the filters in use", () => {
	it("are named over the sheet, and taken off one by one or together", async () => {
		await withPage("", async page => {
			const strip = page.locator(".tabula-filters")

			expect(await strip.count()).toBe(0)
			await page.evaluate(() => {
				const sheet = window.__workspace?.sheet()

				if (sheet) {
					sheet.filters.value = {
						barcode: { kind: "values", keys: [""] },
						cost: { kind: "range", from: "10", to: null }
					}
				}
			})
			await expect
				.poll(() => strip.locator(".tabula-filters-chip").allTextContents())
				.toEqual(["Barkod: boş", "Son maliyet: 10 ve üstü"])
			await expect.poll(() => strip.locator(".tabula-filters-rows").textContent()).toBe("25 / 40 satır")

			await strip.getByRole("button", { name: "Süzgeci kaldır: Barkod" }).click()
			await expect.poll(() => strip.locator(".tabula-filters-rows").textContent()).toBe("31 / 40 satır")
			await strip.getByRole("button", { name: "Hepsini kaldır" }).click()
			await expect.poll(() => strip.count()).toBe(0)
		})
	})

	it("clears the filter's boxes with a press", async () => {
		await withPage("", async page => {
			await header(page, COST).hover()
			await header(page, COST).locator(".tabula-grid-th-menu").click()
			await page.locator(".tabula-grid-menu-filter").click()

			const search = page.locator(".tabula-grid-filter-search")

			await search.fill("12")
			await page.locator(".tabula-grid-filter-from").fill("3")
			expect(await page.locator(".tabula-grid-filter .tabula-clear").count()).toBe(2)
			await page.locator(".tabula-clearable", { has: search }).locator(".tabula-clear").click()
			expect(await search.inputValue()).toBe("")
			expect(await page.locator(".tabula-grid-filter .tabula-clear").count()).toBe(1)
		})
	})
})

describe("find and replace", () => {
	it("clears its boxes, and keeps the keyboard in them", async () => {
		await withPage("", async page => {
			await tool(page, "find").click()
			await page.keyboard.type("URN-1003")
			await expect.poll(() => page.locator(".tabula-find-count").textContent()).toBe("1 / 1 hücre")
			await page.locator(".tabula-find .tabula-clear").click()
			await page.keyboard.type("URN-10")
			await expect.poll(() => page.locator(".tabula-find-count").textContent()).toBe("1 / 40 hücre")
		})
	})

	it("looks in every tab, opens the one a cell is in, and replaces in all of them", async () => {
		await withPage("", async page => {
			const scope = page.locator(".tabula-find-scope")

			await tool(page, "find").click()
			await scope.getByRole("button", { name: "Bütün sekmelerde" }).click()
			await page.keyboard.press("Tab")
			await page.locator(".tabula-find input").first().fill("003")
			await expect.poll(() => page.locator(".tabula-find-count").textContent()).toBe("1 / 2 hücre")

			await page.getByRole("button", { name: "Sonraki" }).click()
			await expect.poll(() => page.locator(".tabula-tabs-tab.is-active").textContent()).toContain("liste-02")
			await expect.poll(() => cell(page, 2, CODE).textContent()).toContain("URN-2003")
			await expect.poll(() => cell(page, 2, CODE).getAttribute("class")).toContain("is-found")
			expect(await page.locator(".tabula-find input").first().inputValue()).toBe("003")

			await page.locator(".tabula-find input").nth(1).fill("X3")
			await page.getByRole("button", { name: "Tümünü değiştir" }).click()
			await expect.poll(() => cell(page, 2, CODE).textContent()).toContain("URN-2X3")
			await page.locator('[data-tab="1"]').click()
			await expect.poll(() => cell(page, 2, CODE).textContent()).toContain("URN-1X3")
		})
	})
})

describe("what was changed", () => {
	it("puts the cells selected back as they were, from the menu", async () => {
		await withPage("", async page => {
			await cell(page, 0, EURO).click({ button: "right" })
			expect(await page.locator('[data-key="tabula:restore"]').isDisabled()).toBe(true)
			await page.keyboard.press("Escape")

			await cell(page, 0, EURO).click()
			await page.keyboard.type("99")
			await page.keyboard.press("Enter")
			await page.keyboard.type("98")
			await page.keyboard.press("Enter")
			await cell(page, 0, EURO).click({ button: "right" })
			await page.locator('[data-key="tabula:restore"]').click()
			await expect.poll(() => valueAt(page, 0, "euro")).toBe("10")
			// The other change stays: this is not undo.
			expect(await valueAt(page, 1, "euro")).toBe("98")
		})
	})

	const rowsOf = (changes: Locator): Locator => changes.locator(".tabula-changes-rows .tabula-changes-row")

	it("stays under its header in a long list, which has a bar of its own", async () => {
		await withPage("&changes=1&rows=1200", async page => {
			const changes = page.locator(".tabula-changes")
			const head = changes.locator(".is-head")
			const rows = changes.locator(".tabula-changes-rows")
			const thumb = changes.locator(".tabula-thumb.is-vertical")

			await page.evaluate(() => {
				const sheet = window.__workspace!.sheet()!

				sheet.store.setCells(
					sheet.store.rowIds().map((rowId, index) => ({ rowId, field: "barcode", value: `B${index}` }))
				)
			})
			await expect.poll(() => thumb.count()).toBe(1)

			const top = (await head.boundingBox())!
			const area = (await rows.boundingBox())!
			const bar = (await thumb.boundingBox())!

			expect(await head.innerText()).toContain("Eski değer")
			// The bar is beside the rows, and the rows start where the header ends.
			expect(bar.x).toBeGreaterThanOrEqual(area.x + area.width)
			expect(Math.abs(area.y - top.y - top.height)).toBeLessThanOrEqual(1)

			// Dragged far down, more lines come and the header has not moved.
			await page.mouse.move(bar.x + 2, bar.y + 8)
			await page.mouse.down()
			await page.mouse.move(bar.x + 2, bar.y + 200, { steps: 10 })
			await page.mouse.up()
			await expect.poll(() => rowsOf(changes).count()).toBeGreaterThan(100)
			expect(await head.boundingBox()).toEqual(top)

			// The columns of the header and of the rows are in line.
			const of = (line: Locator, index: number) =>
				line
					.locator('[role="columnheader"], [role="cell"], [role="rowheader"]')
					.nth(index)
					.evaluate(element => Math.round(element.getBoundingClientRect().left))

			for (const index of [1, 2, 3]) {
				expect(
					Math.abs((await of(head, index)) - (await of(rowsOf(changes).first(), index)))
				).toBeLessThanOrEqual(1)
			}
		})
	})

	it("is searched by what names the row, its column and its values, and what is found is put back at once", async () => {
		await withPage("&changes=1&rows=300", async page => {
			const changes = page.locator(".tabula-changes")
			const search = changes.locator(".tabula-search-box")

			await page.evaluate(() => {
				const sheet = window.__workspace!.sheet()!

				sheet.store.setCells(
					sheet.store
						.rowIds()
						.flatMap((rowId, index) => [
							{ rowId, field: "barcode", value: `YENİ-${index}` },
							...(index < 3 ? [{ rowId, field: "euro", value: "77" }] : [])
						])
				)
			})
			await search.fill("urn-1002")
			await expect.poll(() => rowsOf(changes).count()).toBe(2)
			// By its description, its new value whatever the case, and a column.
			await search.fill("örnek ürün 250")
			await expect.poll(() => rowsOf(changes).count()).toBe(1)
			await search.fill("yeni-299")
			await expect.poll(() => rowsOf(changes).count()).toBe(1)
			await search.fill("euro")
			await expect.poll(() => rowsOf(changes).count()).toBe(3)
			await changes.getByRole("button", { name: "Bulunan 3 değişikliği eskisine döndür" }).click()
			await expect.poll(() => changes.textContent()).toContain("“euro” geçen bir değişiklik yok.")
			expect(await valueAt(page, 0, "euro")).toBe("10")
			expect(await valueAt(page, 0, "barcode")).toBe("YENİ-0")

			await changes.locator(".tabula-clear").click()
			await expect.poll(() => rowsOf(changes).count()).toBe(100)
		})
	})

	it("leaves a row added that holds only the schema's defaults out of the list", async () => {
		await withPage("&changes=1&defaults=1", async page => {
			const changes = page.locator(".tabula-changes")
			const rowId = await page.evaluate(
				() => window.__workspace!.sheet()!.store.appendRows([{ values: { unit: "ADET" } }])[0]!
			)

			await expect.poll(() => changes.textContent()).toContain("Değişiklik yok.")
			await page.evaluate(id => window.__workspace!.sheet()!.store.setCell(id, "code", "URN-YENİ"), rowId)
			await expect.poll(() => rowsOf(changes).count()).toBe(1)
			expect(await rowsOf(changes).first().textContent()).toContain("2 değer")
		})
	})

	it("is listed with what it was, by column, each put back with a press", async () => {
		await withPage("&changes=1", async page => {
			const changes = page.locator(".tabula-changes")

			await expect.poll(() => changes.textContent()).toContain("Değişiklik yok.")
			await cell(page, 0, EURO).click()
			await page.keyboard.type("99")
			await page.keyboard.press("Enter")
			await cell(page, 1, BARCODE).click()
			await page.keyboard.press("Delete")
			await expect
				.poll(() =>
					rowsOf(changes).evaluateAll(rows =>
						rows.map(row =>
							[row.querySelector(".tabula-changes-go"), ...row.querySelectorAll('[role="cell"]')]
								.slice(0, 4)
								.map(each => each?.textContent)
						)
					)
				)
				.toEqual([
					["URN-1001", "EURO", "10,000", "99,000"],
					["URN-1002", "Barkod", "869-11", "boş"]
				])

			await changes.locator('[data-column="barcode"]').click()
			await expect.poll(() => rowsOf(changes).count()).toBe(1)
			await changes.getByRole("button", { name: "Eskisine dön: URN-1002, Barkod" }).click()
			await expect.poll(() => valueAt(page, 1, "barcode")).toBe("869-11")
			await expect.poll(() => rowsOf(changes).count()).toBe(1)
		})
	})
})

describe("the tools' last two", () => {
	it("lists the keyboard's shortcuts, and asks the page for the file", async () => {
		await withPage("", async page => {
			await tool(page, "help").click()
			await expect.poll(() => page.locator(".tabula-tool-help").textContent()).toContain("Ctrl+Enter")
			await page.keyboard.press("Escape")
			await tool(page, "download").click()
			expect(await page.evaluate(() => window.__workspace?.downloads())).toBe(1)
		})
	})
})

describe("a sheet whose rows are still coming", () => {
	const line = (page: Page): Locator => page.locator(".tabula-arriving")
	const more = (page: Page, count: number) => page.evaluate(n => window.__workspace!.more(n), count)
	const size = (page: Page) => page.evaluate(() => window.__workspace!.sheet()!.store.size)

	it("can be typed into at once, and takes the rest in as no change of the user's", async () => {
		await withPage("&rows=40&coming=120&fixed=1", async page => {
			expect((await line(page).innerText()).replace(/\s+/g, " ")).toBe("Satırlar geliyor: 40 / 120")
			expect(await page.locator(".tabula-tool-rows").count()).toBe(0)
			expect(await page.locator('[data-tool="find"]').isDisabled()).toBe(true)
			expect(await page.locator('[data-tool="download"]').isDisabled()).toBe(true)

			const number = await page.locator(".tabula-grid-rh").first().boundingBox()

			// A cell open as the rows come stays open, with what was typed in it.
			await cell(page, 2, COST).click()
			await page.keyboard.type("12")
			await more(page, 40)
			expect((await line(page).innerText()).replace(/\s+/g, " ")).toBe("Satırlar geliyor: 80 / 120")
			await page.keyboard.type("5")
			await page.keyboard.press("Enter")
			expect(await valueAt(page, 2, "cost")).toBe("125")

			await more(page, 40)
			expect(await line(page).count()).toBe(0)
			expect(await size(page)).toBe(120)
			expect(await page.locator('[data-tool="find"]').isDisabled()).toBe(false)
			await page.waitForFunction(() => window.__workspace!.sheet()!.counts.rows === 120)
			expect(await page.locator('[data-rows="changed"]').innerText()).toContain("1")
			// The sheet did not move under the pointer.
			expect((await page.locator(".tabula-grid-rh").first().boundingBox())?.y).toBe(number?.y)

			await page.keyboard.press("Control+z")
			expect(await valueAt(page, 2, "cost")).toBe("3")
			expect(await size(page)).toBe(120)

			// No barcode of theirs was asked about, and each account only once.
			const asked = await page.evaluate(() => window.__workspace!.asked)

			expect(asked.check).toEqual([])
			expect(asked.resolve.length).toBeLessThanOrEqual(2)
		})
	})

	it("holds back what goes down to the last row until every row is here", async () => {
		await withPage("&rows=40&coming=120&fixed=1", async page => {
			const euro = () =>
				page.evaluate(() => {
					const { store } = window.__workspace!.sheet()!

					return store.rowIds().filter(rowId => store.get(rowId, "euro") === null).length
				})
			const said = page.locator(".tabula-grid-entry-notice")

			await header(page, EURO).click()
			await page.keyboard.press("Delete")
			expect(await said.innerText()).toContain("Satırların hepsi henüz gelmedi")
			expect(await euro()).toBe(0)

			// A few rows that do not reach the last are the user's own to clear.
			await cell(page, 1, EURO).click()
			await cell(page, 3, EURO).click({ modifiers: ["Shift"] })
			await page.keyboard.press("Delete")
			expect(await euro()).toBe(3)

			// What was typed for the whole column waits in its editor, and the column takes the new rows in.
			await header(page, EURO).click()
			await page.keyboard.type("7")
			await page.keyboard.press("Control+Enter")
			expect(await said.innerText()).toContain("Satırların hepsi henüz gelmedi")
			await more(page, 80)
			expect(await said.count()).toBe(0)
			await page.keyboard.press("Control+Enter")
			expect(
				await page.evaluate(() => {
					const { store } = window.__workspace!.sheet()!

					return store.rowIds().filter(rowId => String(store.get(rowId, "euro")) === "7").length
				})
			).toBe(120)
		})
	})

	it("keeps sorting, filtering and a whole column's filling for later, in every menu", async () => {
		await withPage("&rows=40&coming=120&fixed=1", async page => {
			await header(page, COST).click({ button: "right" })
			expect(await page.locator(".tabula-grid-menu-sort-asc").isDisabled()).toBe(true)
			expect(await page.locator(".tabula-grid-menu-filter").isDisabled()).toBe(true)
			expect(await page.locator(".tabula-grid-menu-pin").isDisabled()).toBe(false)
			await page.keyboard.press("Escape")

			await cell(page, 1, COST).click({ button: "right" })
			expect(await page.locator('.tabula-grid-context [data-key="tabula:filterSort"]').isDisabled()).toBe(true)
			expect(await page.locator('.tabula-grid-context [data-key="tabula:fillColumn"]').isDisabled()).toBe(true)
			await page.keyboard.press("Escape")

			await page.keyboard.press("Control+h")
			expect(await page.evaluate(() => window.__workspace!.notices())).toHaveLength(1)
			expect(await page.locator(".tabula-workspace-find input").count()).toBe(0)

			await more(page, 80)
			await header(page, COST).click({ button: "right" })
			await page.locator(".tabula-grid-menu-sort-desc").click()
			expect((await cell(page, 0, COST).innerText()).trim()).toBe("120,000")
		})
	})

	it("says when the rest did not come, and asks for it again", async () => {
		await withPage("&rows=40&coming=120&fixed=1", async page => {
			await page.evaluate(() => window.__workspace!.stopComing())
			expect((await line(page).innerText()).replace(/\s+/g, " ")).toBe(
				"Satırların kalanı gelmedi: 40 / 120 Yeniden dene"
			)
			await line(page).getByRole("button").click()
			expect(await page.evaluate(() => window.__workspace!.resumed())).toBe(1)

			await page.evaluate(() => window.__workspace!.stopComing(true))
			expect(await line(page).innerText()).toContain("Satırların kalanı güncellenemedi:")
		})
	})

	it("says so on a phone too, held at the tools' right end", async () => {
		await withPage(
			"&rows=40&coming=120&fixed=1",
			async page => {
				const box = await line(page).boundingBox()

				expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(390)
				expect(box?.x ?? -1).toBeGreaterThanOrEqual(0)
			},
			{ width: 390, height: 780 }
		)
	})
})

describe("columns nobody types into", () => {
	const KIND = 8
	const BOTH = 9
	const shown = async (page: Page, row: number, col: number): Promise<string> =>
		(await cell(page, row, col).innerText()).trim()

	it("open filled by their record and worked out, and nothing counts as changed", async () => {
		await withPage("&worked=1", async page => {
			expect(await shown(page, 0, KIND)).toBe("Stok")
			expect(await shown(page, 0, BOTH)).toBe("11,00")
			expect(await page.evaluate(() => window.__workspace!.sheet()!.counts.changed)).toBe(0)
		})
	})

	it("follow what is typed, and Ctrl+Z", async () => {
		await withPage("&worked=1", async page => {
			await cell(page, 0, EURO).click()
			await page.keyboard.type("5,5")
			await page.keyboard.press("Enter")
			expect(await shown(page, 0, BOTH)).toBe("6,50")

			await page.keyboard.press("Control+z")
			expect(await shown(page, 0, BOTH)).toBe("11,00")
		})
	})

	it("show nothing in a row nobody typed into, and a value once something is", async () => {
		await withPage("&worked=1&rows=0", async page => {
			expect(await shown(page, 0, BOTH)).toBe("")

			await cell(page, 0, COST).click()
			await page.keyboard.type("3")
			await page.keyboard.press("Enter")
			expect(await shown(page, 0, BOTH)).toBe("3,00")
			expect(await shown(page, 1, BOTH)).toBe("")
		})
	})
})

describe("the changes list's movement", () => {
	const lines = (page: Page): Locator => page.locator(".tabula-changes-rows .tabula-changes-row")
	/** Every row's price typed, and the first three rows' cost. */
	const change = async (page: Page): Promise<void> => {
		await page.evaluate(() => {
			const { store } = window.__workspace!.sheet()!

			store.setCells(
				store
					.rowIds()
					.flatMap((rowId, index) => [
						{ rowId, field: "euro", value: "40" },
						...(index < 3 ? [{ rowId, field: "cost", value: "77" }] : [])
					])
			)
		})
		await expect.poll(() => lines(page).count()).toBeGreaterThan(0)
		await still(page)
	}

	it("slides the mark to the column pressed, lets lines go and brings the button", async () => {
		await withPage("&changes=1&rows=12", async page => {
			await change(page)

			const all = page.locator(".tabula-changes-all")
			const thumb = page.locator(".tabula-switch-thumb")
			const cost = page.locator('.tabula-changes [data-column="cost"]')
			const from = (await thumb.boundingBox())!.x
			const list = (await page.locator(".tabula-changes-list").boundingBox())!

			expect(await all.count()).toBe(0)
			await cost.click()

			// On its way: the lines that go are still seen, where they were, and the mark is sliding.
			const moving = await page.evaluate(() => ({
				leaving: document.querySelectorAll(".tabula-line-leave-active").length,
				sliding: document
					.getAnimations()
					.some(each => ((each.effect as KeyframeEffect).target as Element).matches(".tabula-switch-thumb"))
			}))

			expect(moving).toEqual({ leaving: 12, sliding: true })
			await still(page)
			expect(await lines(page).count()).toBe(3)
			expect(await all.innerText()).toBe("Bu sütunu eskisine döndür")

			const to = (await thumb.boundingBox())!

			expect(to.x).toBeGreaterThan(from)
			expect(Math.abs(to.x - (await cost.boundingBox())!.x)).toBeLessThanOrEqual(1)
			// The button came over the list, which has not moved.
			expect(await page.locator(".tabula-changes-list").boundingBox()).toEqual(list)
		})
	})

	it("does not move for who asked for no movement", async () => {
		await withPage("&changes=1&rows=12", async page => {
			await page.emulateMedia({ reducedMotion: "reduce" })
			await change(page)
			await page.locator('.tabula-changes [data-column="cost"]').click()
			await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))))
			expect(await lines(page).count()).toBe(3)
		})
	})

	it("shows all of a short list in a window as tall as it, with no scroll bar", async () => {
		await withPage("&changes=1&rows=12", async page => {
			await page.addStyleTag({ content: ".changes { height: auto; max-height: 420px; }" })
			await page.evaluate(() => {
				const { store } = window.__workspace!.sheet()!

				store.setCells(
					store
						.rowIds()
						.slice(0, 2)
						.map(rowId => ({ rowId, field: "euro", value: "40" }))
				)
			})
			await expect.poll(() => lines(page).count()).toBe(2)
			await still(page)
			expect(await page.locator(".tabula-changes .tabula-thumb").count()).toBe(0)

			await change(page)
			await expect.poll(() => page.locator(".tabula-changes .tabula-thumb").count()).toBe(1)
		})
	})

	it("marks what a search found in the lines", async () => {
		await withPage("&changes=1&rows=12", async page => {
			await change(page)
			await page.locator(".tabula-changes .tabula-search-box").fill("ÜRÜN 12")
			await expect.poll(() => lines(page).count()).toBe(1)
			await still(page)
			expect(await page.locator(".tabula-found").allTextContents()).toEqual(["ürün 12"])
			expect(await page.locator(".tabula-changes-all").innerText()).toBe("Bulunan 1 değişikliği eskisine döndür")
		})
	})

	it("cuts neither a code nor a value in two on a phone", async () => {
		await withPage(
			"&changes=1&rows=12",
			async page => {
				await change(page)

				for (const part of [".tabula-changes-go", ".is-before", ".is-after"]) {
					expect((await lines(page).first().locator(part).boundingBox())!.height).toBeLessThan(30)
				}
			},
			{ width: 390, height: 780 }
		)
	})

	it("keeps its columns to one line, the rest in a list that is searched, and a long text to three", async () => {
		await withPage(
			"&changes=1&rows=12&worked=1",
			async page => {
				await change(page)
				await page.evaluate(() => {
					const { store } = window.__workspace!.sheet()!
					const rowId = store.rowIds()[0]!

					for (const field of ["code", "cost", "barcode", "accountName"]) {
						store.setCell(rowId, field, "5")
					}

					store.setCell(rowId, "unit", "KG")
					store.setCell(rowId, "name", "uzun bir açıklama ".repeat(60))
				})
				await still(page)

				const switcher = page.locator(".tabula-changes-columns .tabula-switch").first()
				const more = switcher.locator(".tabula-switch-more > button")
				const thumb = switcher.locator(".tabula-switch-thumb")
				const item = (name: string) => page.locator(".tabula-switch-item").filter({ hasText: name })
				const room = (await page.locator(".tabula-changes-choices").boundingBox())!

				// In one line, inside its room, and the button says how many are not in it.
				const box = (await switcher.boundingBox())!

				expect(box.height).toBeLessThanOrEqual(34)
				expect(box.x + box.width).toBeLessThanOrEqual(room.x + room.width + 1)

				const inLine = await switcher.locator(":scope > button").count()

				expect((await more.innerText()).trim()).toBe(`+${8 - inLine} sütun`)
				await more.click()
				expect(await page.locator(".tabula-switch-item").count()).toBe(8 - inLine)
				await item("Barkod").click()
				await still(page)
				expect(await lines(page).count()).toBe(1)

				// The button says which of them is pressed, and the mark stands on it.
				expect((await more.innerText()).trim()).toBe("Barkod 1")

				const on = (await thumb.boundingBox())!
				const at = (await more.boundingBox())!

				expect(Math.abs(on.x - at.x)).toBeLessThanOrEqual(1)
				expect(Math.abs(on.width - at.width)).toBeLessThanOrEqual(1)

				// At every width: from the first button to the last, all of the line is inside its room.
				for (let width = 340; width <= 1180; width += 60) {
					await page.setViewportSize({ width, height: 900 })
					await still(page)

					const over = () =>
						page.locator(".tabula-changes-choices").evaluate(around => {
							const { left, right } = around.getBoundingClientRect()
							const buttons = [
								...around.querySelectorAll(".tabula-switch:not(.tabula-switch-ruler) button")
							]
							const boxes = buttons.map(button => button.getBoundingClientRect())

							return {
								left: Math.min(...boxes.map(box => box.left)) >= left,
								right: Math.max(...boxes.map(box => box.right)) <= right + 0.5,
								lines: new Set(boxes.map(box => Math.round(box.top))).size
							}
						})

					// A frame after the window, as it is measured anew.
					await expect.poll(over).toEqual({ left: true, right: true, lines: 1 })
				}

				await page.setViewportSize({ width: 420, height: 900 })
				await still(page)
				await page.getByRole("button", { name: /^Hepsi/ }).click()
				await still(page)
				await page.locator(".tabula-changes .tabula-search-box").fill("uzun bir")
				await expect.poll(() => lines(page).count()).toBeGreaterThan(0)
				await still(page)

				const name = lines(page).filter({ hasText: "Ürün açıklaması" })

				expect((await name.locator(".is-after").boundingBox())!.height).toBeLessThan(70)
				expect(await name.locator(".is-after").getAttribute("title")).toContain("uzun bir")
			},
			{ width: 420, height: 900 }
		)
	})
})

describe("which value stays, when someone else changed it too", () => {
	const asks = (page: Page): Locator => page.locator(".tabula-clashes")
	const rowsOf = (page: Page): Locator => page.locator(".tabula-clashes-row")
	const cellsOf = (page: Page): Locator => page.locator(".tabula-clashes-cell")
	const side = (page: Page, cell: number, which: "Sistemdeki" | "Benimki"): Locator =>
		cellsOf(page)
			.nth(cell)
			.getByRole("radio", { name: new RegExp(`^${which}:`) })
	/** Every row's price typed by the user, the first `theirs` of them changed by someone else as well. */
	const clash = async (page: Page, theirs: number): Promise<void> => {
		await page.evaluate(() => {
			const { store } = window.__workspace!.sheet()!

			store.setCells(store.rowIds().map(rowId => ({ rowId, field: "euro", value: "40" })))
		})
		await page.evaluate(count => window.__workspace!.someoneElse(count), theirs)
		await asks(page).waitFor()
		await still(page)
	}
	const prices = (page: Page): Promise<Record<string, number>> =>
		page.evaluate(() => {
			const { store } = window.__workspace!.sheet()!
			const counts: Record<string, number> = {}

			for (const rowId of store.rowIds()) {
				const price = String(store.get(rowId, "euro"))

				counts[price] = (counts[price] ?? 0) + 1
			}

			return counts
		})
	const foot = async (page: Page): Promise<string> =>
		(await page.locator(".tabula-clashes-foot").innerText()).replace(/\s+/g, " ")

	it("shows both side by side, the user's marked, and takes the one pressed, there and back", async () => {
		await withPage("&clashes=1&rows=12", async page => {
			await clash(page, 3)
			expect(await rowsOf(page).first().innerText()).toMatch(
				/Örnek ürün 1\s+URN-1001\s+EURO\s+Siz açtığınızda 10,000\s+55,000\s+40,000/
			)
			expect(await side(page, 0, "Benimki").isChecked()).toBe(true)
			expect(await foot(page)).toBe("Hepsinde sizinki kalacak Kaydet 3")

			await side(page, 0, "Sistemdeki").check()
			expect(await prices(page)).toEqual({ 40: 11, 55: 1 })
			expect(await side(page, 0, "Sistemdeki").isChecked()).toBe(true)
			expect(await foot(page)).toBe("2 alanda sizinki, 1 alanda sistemdeki kalacak Kaydet 2")
			// The row stays to be seen, and the user's value with it.
			expect(await rowsOf(page).count()).toBe(3)

			await side(page, 0, "Benimki").check()
			expect(await prices(page)).toEqual({ 40: 12 })
		})
	})

	it("is chosen with the arrow keys as any radio is", async () => {
		await withPage("&clashes=1&rows=12", async page => {
			await clash(page, 2)
			await side(page, 0, "Benimki").focus()
			await page.keyboard.press("ArrowLeft")
			expect(await side(page, 0, "Sistemdeki").isChecked()).toBe(true)
			expect(await prices(page)).toEqual({ 40: 11, 55: 1 })
		})
	})

	it("takes a side for a thousand at once, then the exceptions, and lists either side's", async () => {
		await withPage("&clashes=1&rows=1500", async page => {
			await clash(page, 1000)
			// No more than a page of rows is drawn, however many clash.
			expect(await rowsOf(page).count()).toBe(40)

			// Its scroll bar is beside the values, over none of them.
			const bar = (await asks(page).locator(".tabula-clashes-body > .tabula-thumb").boundingBox())!
			const value = (await asks(page).locator(".tabula-pick").nth(1).boundingBox())!

			expect(bar.x).toBeGreaterThanOrEqual(value.x + value.width)
			await asks(page).getByRole("button", { name: "Sistemdeki: Hepsini seç" }).click()
			await expect.poll(() => prices(page)).toEqual({ 40: 500, 55: 1000 })
			expect(await foot(page)).toBe("Hepsinde sistemdeki kalacak Kaydet 0")

			await side(page, 1, "Benimki").check()
			await asks(page).getByRole("button", { name: "Benimki 1", exact: true }).click()
			await still(page)
			expect(await rowsOf(page).count()).toBe(1)

			// The last of that side goes to the other: all of them are shown again.
			await side(page, 0, "Sistemdeki").check()
			await still(page)
			expect(await rowsOf(page).count()).toBe(40)
		})
	})

	it("is searched by the row, and either side is taken for those found", async () => {
		await withPage("&clashes=1&rows=60", async page => {
			await clash(page, 40)
			await asks(page).locator(".tabula-search-box").fill("ürün 1")
			await expect.poll(() => rowsOf(page).count()).toBe(11)
			await asks(page).getByRole("button", { name: "Sistemdeki: Bulunanları seç" }).click()
			await expect.poll(() => prices(page)).toEqual({ 40: 49, 55: 11 })
		})
	})

	it("is as tall as what it holds, and no taller than its room", async () => {
		await withPage("&clashes=1&rows=60", async page => {
			await clash(page, 1)

			const one = (await asks(page).boundingBox())!.height

			expect(one).toBeLessThan(420)
			expect(await asks(page).locator(".tabula-clashes-body > .tabula-thumb").count()).toBe(0)
			await page.evaluate(() => window.__workspace!.someoneElse(0))
			await clash(page, 30)
			expect((await asks(page).boundingBox())!.height).toBeGreaterThan(one)
			expect((await asks(page).boundingBox())!.height).toBeLessThanOrEqual(860)
			// The buttons under the list are still in sight.
			expect(await page.locator(".save").isVisible()).toBe(true)
		})
	})

	it("holds the other changes under a line, without those it asks about", async () => {
		await withPage("&clashes=1&rows=12", async page => {
			await clash(page, 3)

			const others = page.locator(".tabula-clashes-others")

			expect(await others.innerText()).toContain("Çakışmayan 9 değişiklik de kaydedilecek")
			await others.click()
			await still(page)
			expect(await page.locator(".tabula-clashes .tabula-changes-rows .tabula-changes-row").count()).toBe(9)
		})
	})

	it("puts a record back with what it fills", async () => {
		await withPage("&clashes=1&rows=12&worked=1", async page => {
			const put = (id: number) =>
				page.evaluate(id => {
					const { store } = window.__workspace!.sheet()!
					const label = `150.01.00${id}`

					store.setCells([
						{ rowId: store.rowIds()[0]!, field: "account", value: { id, label } },
						{ rowId: store.rowIds()[0]!, field: "accountName", value: `Hesap ${id}` }
					])
				}, id)
			const held = () =>
				page.evaluate(() => {
					const { store } = window.__workspace!.sheet()!
					const rowId = store.rowIds()[0]!

					return [(store.get(rowId, "account") as { label: string }).label, store.get(rowId, "accountName")]
				})

			await put(3)
			await page.evaluate(() =>
				window.__workspace!.someoneElse(1, { account: { id: 2, label: "150.01.002" }, accountName: "Hesap 2" })
			)
			await asks(page).waitFor()
			expect(await cellsOf(page).count()).toBe(1)

			await side(page, 0, "Sistemdeki").check()
			expect(await held()).toEqual(["150.01.002", "Hesap 2"])
			await side(page, 0, "Benimki").check()
			expect(await held()).toEqual(["150.01.003", "Hesap 3"])
		})
	})

	it("closes with its button, and fits a phone", async () => {
		await withPage(
			"&clashes=1&rows=12",
			async page => {
				await clash(page, 12)

				for (const part of [".tabula-pick", ".tabula-clashes-what", ".tabula-clashes-col"]) {
					for (const box of await asks(page)
						.locator(part)
						.evaluateAll(all =>
							all.map(each => each.getBoundingClientRect()).map(({ left, right }) => ({ left, right }))
						)) {
						expect(box.left).toBeGreaterThanOrEqual(20)
						expect(box.right).toBeLessThanOrEqual(370)
					}
				}

				await asks(page).getByRole("button", { name: "Kapat" }).click()
				await expect.poll(() => asks(page).count()).toBe(0)
			},
			{ width: 390, height: 780 }
		)
	})
})
