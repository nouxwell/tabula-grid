import { neverAborted } from "./async.js"
import type { AdapterContext } from "./contract.js"
import { sequence } from "./ids.js"
import { Listeners } from "./listeners.js"
import type { RowId, RowStore, StoreChange } from "./rows.js"
import type { ReportedIssue, SheetIssues } from "./sheetIssues.js"
import type { CellValue } from "./value.js"

/** A row asked about, with its values as the sheet holds them. */
export interface CheckedRow {
	readonly rowId: RowId
	readonly values: Readonly<Record<string, CellValue>>
}

/**
 * What only the backend can tell of a row while it is typed, such as whether a barcode belongs to
 * another product. Asked about many rows at a time; the answer is put on the cells as issues.
 */
export interface CheckAdapter {
	/** A row is asked about when one of these fields changes to hold something. */
	readonly fields: readonly string[]
	check(rows: readonly CheckedRow[], context: AdapterContext): Promise<readonly ReportedIssue[]>
}

export interface CellChecksOptions {
	readonly store: RowStore
	readonly issues: SheetIssues
	readonly adapter: CheckAdapter
	/** Milliseconds to wait after the last change. 500 by default. */
	readonly delay?: number
	/** How many rows go in one request. 500 by default. */
	readonly batchSize?: number
	readonly createRequestId?: () => string
}

/** The `source` its issues carry. */
export const CHECK_SOURCE = "check"

/**
 * Asks a `CheckAdapter` about the rows the user changes, a moment after they change and many at a
 * time, and puts what it finds on the sheet. An answer about a row that changed again meanwhile is
 * let go: the row is asked about once more. A request that fails leaves the rows as they are; the
 * backend checks everything again when they are sent.
 */
export class CellChecks {
	readonly #store: RowStore
	readonly #issues: SheetIssues
	readonly #adapter: CheckAdapter
	readonly #fields: ReadonlySet<string>
	readonly #delay: number
	readonly #batchSize: number
	readonly #requestId: () => string
	readonly #listeners = new Listeners<CellChecks>()
	readonly #stop: () => void
	/** The rows waiting to be asked about. */
	readonly #waiting = new Set<RowId>()
	/** The rows asked about now, and whether each has changed since. */
	readonly #asked = new Map<RowId, boolean>()
	#timer: ReturnType<typeof setTimeout> | null = null
	#running: Promise<void> | null = null
	#failed = false
	#disposed = false

	constructor(options: CellChecksOptions) {
		this.#store = options.store
		this.#issues = options.issues
		this.#adapter = options.adapter
		this.#fields = new Set(options.adapter.fields)
		this.#delay = options.delay ?? 500
		this.#batchSize = Math.max(1, options.batchSize ?? 500)
		this.#requestId = options.createRequestId ?? sequence("check")
		this.#stop = this.#store.subscribe(change => this.#onChange(change))
	}

	/** How many rows are waiting for an answer. */
	get pending(): number {
		return new Set([...this.#waiting, ...this.#asked.keys()]).size
	}

	/** Whether the last request failed, until one goes through. */
	get failed(): boolean {
		return this.#failed
	}

	/** Whether a change of the field makes its row be asked about. */
	follows(field: string): boolean {
		return this.#fields.has(field)
	}

	/**
	 * Asks about rows as they would be, such as before a column is filled, and gives back what is
	 * found. Nothing is put on the sheet. Rejects when the question cannot be asked.
	 */
	async ask(rows: readonly CheckedRow[]): Promise<ReportedIssue[]> {
		const found: ReportedIssue[] = []

		for (let at = 0; at < rows.length; at += this.#batchSize) {
			found.push(
				...(await this.#adapter.check(rows.slice(at, at + this.#batchSize), {
					signal: neverAborted(),
					requestId: this.#requestId()
				}))
			)
		}

		return found
	}

	subscribe(listener: (checks: CellChecks) => void): () => void {
		return this.#listeners.add(listener)
	}

	/** Asks about the rows waiting now, and settles once every answer is in. */
	async settled(): Promise<void> {
		while (!this.#disposed && (this.#waiting.size > 0 || this.#running)) {
			await (this.#running ?? this.#run())
		}
	}

	dispose(): void {
		this.#disposed = true
		this.#stop()
		this.#waiting.clear()

		if (this.#timer !== null) {
			clearTimeout(this.#timer)
		}
	}

	#onChange(change: StoreChange): void {
		let added = false

		for (const operation of change.operations) {
			if (operation.kind === "remove") {
				for (const row of operation.rows) {
					this.#waiting.delete(row.rowId)
				}
			} else if (operation.kind === "set" && this.#fields.has(operation.field)) {
				if (this.#asked.has(operation.rowId)) {
					this.#asked.set(operation.rowId, true)
				}

				if (this.#holds(operation.rowId)) {
					this.#waiting.add(operation.rowId)
					added = true
				} else {
					this.#waiting.delete(operation.rowId)
				}
			}
		}

		if (added) {
			if (this.#timer !== null) {
				clearTimeout(this.#timer)
			}

			this.#timer = setTimeout(() => {
				this.#timer = null
				void this.settled()
			}, this.#delay)
			this.#listeners.emit(this)
		}
	}

	#holds(rowId: RowId): boolean {
		return [...this.#fields].some(field => {
			const value = this.#store.get(rowId, field)

			return value !== null && value !== ""
		})
	}

	#run(): Promise<void> {
		const run = this.#ask().finally(() => {
			this.#running = null
			this.#listeners.emit(this)
		})

		this.#running = run

		return run
	}

	async #ask(): Promise<void> {
		const rowIds = [...this.#waiting].slice(0, this.#batchSize)

		for (const rowId of rowIds) {
			this.#waiting.delete(rowId)
			this.#asked.set(rowId, false)
		}

		try {
			const found = await this.#adapter.check(
				rowIds
					.filter(rowId => this.#store.has(rowId))
					.map(rowId => Object.freeze({ rowId, values: this.#store.values(rowId) })),
				{ signal: neverAborted(), requestId: this.#requestId() }
			)

			if (!this.#disposed) {
				const still = new Set(rowIds.filter(rowId => this.#asked.get(rowId) === false))

				this.#failed = false
				this.#issues.report(
					CHECK_SOURCE,
					found.filter(issue => still.has(issue.rowId)),
					still
				)
			}
		} catch {
			this.#failed = true
		} finally {
			for (const rowId of rowIds) {
				this.#asked.delete(rowId)
			}
		}
	}
}
