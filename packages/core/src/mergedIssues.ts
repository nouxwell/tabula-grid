import { Listeners } from "./listeners.js"
import type { RowId, RowStore } from "./rows.js"
import type { ModuleSchema } from "./schema.js"
import type { Issue, IssueSet, IssueSummary, SheetValidator } from "./validation.js"

interface IssueIndex {
	readonly sheet: Issue[]
	readonly rows: Map<RowId, Issue[]>
	readonly cells: Map<RowId, Map<string, Issue[]>>
}

/** The local validator's issues and the backend's, read as one set. */
export class MergedIssues implements IssueSet {
	readonly #local: SheetValidator
	readonly #store: RowStore
	readonly #schema: ModuleSchema
	readonly #listeners = new Listeners<MergedIssues>()
	readonly #stop: () => void
	#server: readonly Issue[] = []
	#index: IssueIndex | null = null
	#version = 0

	constructor(local: SheetValidator, store: RowStore, schema: ModuleSchema) {
		this.#local = local
		this.#store = store
		this.#schema = schema
		this.#stop = local.subscribe(() => this.#changed())
	}

	get version(): number {
		return this.#version
	}

	/** The backend's issues alone. */
	get server(): readonly Issue[] {
		return this.#server
	}

	issuesAt(rowId: RowId, field: string): readonly Issue[] {
		const own = this.#local.issuesAt(rowId, field)
		const remote = this.#indexed().cells.get(rowId)?.get(field)

		return remote ? [...own, ...remote] : own
	}

	rowIssues(rowId: RowId): readonly Issue[] {
		return this.#indexed().rows.get(rowId) ?? []
	}

	hasIssues(rowId: RowId): boolean {
		const index = this.#indexed()

		return this.#local.hasIssues(rowId) || index.rows.has(rowId) || index.cells.has(rowId)
	}

	issues(): Issue[] {
		const index = this.#indexed()
		const result: Issue[] = [...index.sheet]

		for (const rowId of this.#store.rowIds()) {
			result.push(...(index.rows.get(rowId) ?? []))

			for (const field of this.#schema.fields) {
				result.push(...this.issuesAt(rowId, field.key))
			}
		}

		return result
	}

	summary(): IssueSummary {
		const local = this.#local.summary()
		const rows = this.#local.affectedRows()
		let errors = local.errors
		let warnings = local.warnings
		let stale = 0

		for (const issue of this.#server) {
			if (issue.stale) {
				stale++
			} else if (issue.severity === "error") {
				errors++
			} else {
				warnings++
			}

			if (issue.rowId !== null) {
				rows.add(issue.rowId)
			}
		}

		return { errors, warnings, stale, rows: rows.size }
	}

	/** Whether an error of the backend's still stands on the row. */
	protected serverErrors(rowId: RowId): boolean {
		const index = this.#indexed()
		const stands = (issue: Issue): boolean => issue.severity === "error" && !issue.stale

		return (
			(index.rows.get(rowId)?.some(stands) ?? false) ||
			[...(index.cells.get(rowId)?.values() ?? [])].some(issues => issues.some(stands))
		)
	}

	subscribe(listener: () => void): () => void {
		return this.#listeners.add(listener)
	}

	/** Takes out the backend's issues `drop` picks, and adds `add`. */
	replace(drop: (issue: Issue) => boolean, add: readonly Issue[]): void {
		const kept = this.#server.filter(issue => !drop(issue))

		if (kept.length === this.#server.length && add.length === 0) {
			return
		}

		this.#server = [...kept, ...add]
		this.#index = null
		this.#changed()
	}

	/** Passes each of the backend's issues through `fn`: the same issue, a changed one, or null to drop it. */
	update(fn: (issue: Issue) => Issue | null): void {
		let changed = false
		const next: Issue[] = []

		for (const issue of this.#server) {
			const updated = fn(issue)

			changed ||= updated !== issue

			if (updated) {
				next.push(updated)
			}
		}

		if (changed) {
			this.#server = next
			this.#index = null
			this.#changed()
		}
	}

	dispose(): void {
		this.#stop()
	}

	#indexed(): IssueIndex {
		if (this.#index) {
			return this.#index
		}

		const index: IssueIndex = { sheet: [], rows: new Map(), cells: new Map() }

		for (const issue of this.#server) {
			if (issue.rowId === null) {
				index.sheet.push(issue)
			} else if (issue.field === null) {
				push(index.rows, issue.rowId, issue)
			} else {
				let fields = index.cells.get(issue.rowId)

				if (!fields) {
					fields = new Map()
					index.cells.set(issue.rowId, fields)
				}

				push(fields, issue.field, issue)
			}
		}

		this.#index = index

		return index
	}

	#changed(): void {
		this.#version++
		this.#listeners.emit(this)
	}
}

function push<K>(map: Map<K, Issue[]>, key: K, issue: Issue): void {
	const list = map.get(key)

	if (list) {
		list.push(issue)
	} else {
		map.set(key, [issue])
	}
}
