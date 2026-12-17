import { MergedIssues } from "./mergedIssues.js"
import type { RowId, RowStore, StoreChange } from "./rows.js"
import type { ModuleSchema } from "./schema.js"
import type { Issue, IssueSeverity, SheetValidator } from "./validation.js"

/** Something wrong in a sheet that this package did not find: an import's answer, a backend's check. */
export interface ReportedIssue {
	readonly rowId: RowId
	/** The cell it is about; left out, the row as a whole. */
	readonly field?: string | null
	/** What to show, in the user's language. */
	readonly message: string
	/** What an application words its own message from. `reported` by default. */
	readonly code?: string
	/** `error` by default. */
	readonly severity?: IssueSeverity
	readonly params?: Readonly<Record<string, string>>
}

/**
 * A sheet's own checks with what others found put beside them, for a sheet that is not sent through
 * a `SheetSession`: an import that answers with row numbers, or a question asked of the backend
 * while the user types.
 *
 * What was reported stands until the user changes what it is about: the cell, or any cell of the row
 * when it is about the row. It is not known to be put right by that, only no longer known to be
 * wrong; whoever reported it says so again if it is.
 */
export class SheetIssues extends MergedIssues {
	readonly #local: SheetValidator
	readonly #store: RowStore
	readonly #schema: ModuleSchema
	readonly #unfollow: () => void
	#count = 0

	constructor(local: SheetValidator, store: RowStore, schema: ModuleSchema) {
		super(local, store, schema)

		this.#local = local
		this.#store = store
		this.#schema = schema
		this.#unfollow = store.subscribe(change => this.#onChange(change))
	}

	/** Whether an error stands on the row, found here or reported. */
	hasErrors(rowId: RowId): boolean {
		return this.#local.hasErrors(rowId) || this.serverErrors(rowId)
	}

	/** What was reported, by `source` when given, and still stands. */
	reported(source?: string): readonly Issue[] {
		return source === undefined ? this.server : this.server.filter(issue => issue.source === source)
	}

	/**
	 * Puts what `source` found on the sheet, in place of what it said before: all of it, or with
	 * `rowIds` only what it said of those rows. A row or a field the sheet does not have is passed
	 * over. Returns how many were put on.
	 */
	report(source: string, found: readonly ReportedIssue[], rowIds?: Iterable<RowId>): number {
		const only = rowIds === undefined ? null : new Set(rowIds)
		const issues = found
			.filter(issue => this.#store.has(issue.rowId))
			.map(issue => {
				const field = issue.field != null && this.#schema.has(issue.field) ? issue.field : null

				return Object.freeze({
					id: `${source}|${++this.#count}`,
					scope: field === null ? "row" : "cell",
					source,
					rowId: issue.rowId,
					field,
					targets: Object.freeze([]),
					code: issue.code ?? "reported",
					severity: issue.severity ?? "error",
					blocking: (issue.severity ?? "error") === "error",
					stale: false,
					message: issue.message,
					params: Object.freeze({ ...issue.params })
				} satisfies Issue)
			})

		this.replace(
			issue => issue.source === source && (only === null || (issue.rowId !== null && only.has(issue.rowId))),
			issues
		)

		return issues.length
	}

	/** Takes away what `source` reported, or everything reported. */
	clear(source?: string): void {
		this.replace(issue => source === undefined || issue.source === source, [])
	}

	override dispose(): void {
		this.#unfollow()
		super.dispose()
		this.#local.dispose()
	}

	#onChange(change: StoreChange): void {
		if (this.server.length === 0) {
			return
		}

		const cells = new Set<string>()
		const rows = new Set<RowId>()
		const gone = new Set<RowId>()

		for (const operation of change.operations) {
			if (operation.kind === "set") {
				cells.add(`${operation.rowId}|${operation.field}`)
				rows.add(operation.rowId)
			} else if (operation.kind === "remove") {
				for (const row of operation.rows) {
					gone.add(row.rowId)
				}
			}
		}

		this.replace(
			issue =>
				issue.rowId !== null &&
				(gone.has(issue.rowId) ||
					(issue.field === null ? rows.has(issue.rowId) : cells.has(`${issue.rowId}|${issue.field}`))),
			[]
		)
	}
}
