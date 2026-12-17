<template>
	<!-- The lanes, when the bars have room of their own: pressed, they turn a page towards the pointer. -->
	<div
		v-for="(style, axis) in laneStyles"
		:key="axis"
		class="tabula-lane"
		:class="axis === 'y' ? 'is-vertical' : 'is-horizontal'"
		:style="style"
		aria-hidden="true"
		@mousedown.prevent.stop="turnPage($event, axis)"
		@wheel="passWheel"
	/>
	<div
		v-if="vertical"
		class="tabula-thumb is-vertical"
		:class="{ 'is-dragging': dragging === 'y', 'is-in-lane': lane > 0 }"
		:style="[vertical, layer === undefined ? {} : { zIndex: layer }]"
		aria-hidden="true"
		@wheel="passWheel"
		@pointerdown="grab($event, 'y')"
		@pointermove="follow"
		@pointerup="release"
		@pointercancel="release"
		@mousedown.prevent.stop
	/>
	<div
		v-if="horizontal"
		class="tabula-thumb is-horizontal"
		:class="{ 'is-dragging': dragging === 'x', 'is-in-lane': lane > 0 }"
		:style="[horizontal, layer === undefined ? {} : { zIndex: layer }]"
		aria-hidden="true"
		@wheel="passWheel"
		@pointerdown="grab($event, 'x')"
		@pointermove="follow"
		@pointerup="release"
		@pointercancel="release"
		@mousedown.prevent.stop
	/>
</template>

<script setup lang="ts">
/**
 * The scroll bars of an area of ours that scrolls, drawn as the IONSIS CRM's `AppScrollbar` draws
 * them: a thin rounded thumb that turns the pointer into a hand and darkens under it, and can be
 * dragged. A browser draws its own bars with the arrow whatever a page asks, so the area's own are
 * hidden (`tabula-scroll`) and these are drawn over its edges. The area still scrolls as the
 * browser scrolls it: wheel, keys, touch.
 *
 * Placed beside the area, in the same positioned parent; it follows the area's place and size.
 * `insetTop` and `insetLeft` keep the bars clear of what does not scroll, such as a sheet's header
 * and its pinned columns.
 *
 * With `lane`, the bars are drawn past the area's edges rather than over them, in a strip that many
 * pixels wide: the host leaves that room, as a margin of the area, on the sides that scroll.
 */
import { onBeforeUnmount, shallowRef, watch, type CSSProperties } from "vue"

const props = withDefaults(
	defineProps<{
		target: HTMLElement | null
		insetTop?: number
		insetLeft?: number
		/** The bars' z-index, over an area that floats over others, such as a list of suggestions. */
		layer?: number
		lane?: number
	}>(),
	{ insetTop: 0, insetLeft: 0, layer: undefined, lane: 0 }
)

/** Room kept between a bar and the area's edge, and between the two bars' ends. */
const GAP = 2
/** The room one bar leaves at the end of the other, where they would meet. */
const CORNER = 9
/** A thumb never gets shorter than this, so even a sheet of 50,000 rows has one to hold. */
const SHORTEST = 24

const vertical = shallowRef<CSSProperties | null>(null)
const horizontal = shallowRef<CSSProperties | null>(null)
const dragging = shallowRef<"x" | "y" | null>(null)
const laneStyles = shallowRef<{ readonly x?: CSSProperties; readonly y?: CSSProperties }>({})

let frame = 0
let resizes: ResizeObserver | null = null
let changes: MutationObserver | null = null
let grabbed: { axis: "x" | "y"; from: number; scroll: number; ratio: number } | null = null

interface Track {
	/** Where the track starts, and how long it is. */
	readonly start: number
	readonly length: number
	readonly thumb: number
	/** How far the area scrolls, and how far it has. */
	readonly range: number
	readonly at: number
}

function track(client: number, scroll: number, at: number, inset: number, end: number): Track | null {
	const range = scroll - client
	const length = client - inset - GAP * 2 - end

	if (range < 1 || length < SHORTEST) {
		return null
	}

	// What shows of the part that scrolls, over all of it: a header that stays is not part of it.
	const shown = Math.max(0, client - inset) / Math.max(1, scroll - inset)
	const thumb = Math.min(length, Math.max(SHORTEST, Math.round(length * shown)))

	return { start: inset + GAP, length, thumb, range, at }
}

let tracks: { x: Track | null; y: Track | null } = { x: null, y: null }

function measure(): void {
	frame = 0

	const area = props.target

	if (!area) {
		vertical.value = horizontal.value = null
		laneStyles.value = {}
		tracks = { x: null, y: null }

		return
	}

	const canX = area.scrollWidth - area.clientWidth >= 1
	const canY = area.scrollHeight - area.clientHeight >= 1
	// In lanes of their own the bars do not meet: each ends where the area does.
	const corner = props.lane > 0 ? 0 : CORNER
	const y = track(area.clientHeight, area.scrollHeight, area.scrollTop, props.insetTop, canX ? corner : 0)
	const x = track(area.clientWidth, area.scrollWidth, area.scrollLeft, props.insetLeft, canY ? corner : 0)
	const right = area.offsetLeft + area.clientWidth
	const bottom = area.offsetTop + area.clientHeight

	tracks = { x, y }
	vertical.value = y
		? {
				top: `${area.offsetTop + y.start + ((y.length - y.thumb) * y.at) / y.range}px`,
				left: `${right + props.lane / 2}px`,
				height: `${y.thumb}px`
			}
		: null
	horizontal.value = x
		? {
				top: `${bottom + props.lane / 2}px`,
				left: `${area.offsetLeft + x.start + ((x.length - x.thumb) * x.at) / x.range}px`,
				width: `${x.thumb}px`
			}
		: null

	// A lane's line is drawn on the area's last pixel, where the last cell has its own.
	laneStyles.value =
		props.lane > 0
			? {
					...(canY && {
						y: {
							top: `${area.offsetTop}px`,
							left: `${right - 1}px`,
							width: `${props.lane + 1}px`,
							height: `${area.clientHeight + (canX ? props.lane : 0)}px`
						}
					}),
					...(canX && {
						x: {
							top: `${bottom - 1}px`,
							left: `${area.offsetLeft}px`,
							width: `${area.clientWidth}px`,
							height: `${props.lane + 1}px`
						}
					})
				}
			: {}
}

/** Measures once before the next frame, however many changes asked for it. */
function schedule(): void {
	if (frame === 0) {
		frame = requestAnimationFrame(measure)
	}
}

function observe(area: HTMLElement): void {
	resizes = new ResizeObserver(schedule)
	resizes.observe(area)

	// What it scrolls through: the sheet, which grows with its rows and columns.
	for (const child of Array.from(area.children)) {
		resizes.observe(child)
	}

	// Items added to a list, and the area moved without changing its size.
	changes = new MutationObserver(schedule)
	changes.observe(area, { childList: true, attributes: true, attributeFilter: ["style", "class"] })
	area.addEventListener("scroll", schedule, { passive: true })
}

function forget(area: HTMLElement | null): void {
	resizes?.disconnect()
	changes?.disconnect()
	resizes = changes = null
	area?.removeEventListener("scroll", schedule)
}

watch(
	() => props.target,
	(area, before) => {
		forget(before ?? null)

		if (area) {
			observe(area)
		}

		schedule()
	},
	{ immediate: true }
)

watch(() => [props.insetTop, props.insetLeft, props.lane], schedule)

/** A lane pressed beside its thumb: the area goes a page that way, a little of it kept in sight. */
function turnPage(event: MouseEvent, axis: "x" | "y"): void {
	const area = props.target
	const line = tracks[axis]

	if (event.button !== 0 || !area || !line) {
		return
	}

	const rect = area.getBoundingClientRect()
	const at = axis === "y" ? event.clientY - rect.top : event.clientX - rect.left
	const thumb = line.start + ((line.length - line.thumb) * line.at) / line.range + line.thumb / 2
	const page = axis === "y" ? area.clientHeight - props.insetTop : area.clientWidth - props.insetLeft
	const by = Math.sign(at - thumb) * Math.max(SHORTEST, page * 0.9)
	const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches

	area.scrollBy({ [axis === "y" ? "top" : "left"]: by, behavior: still ? "instant" : "smooth" })
}

/** The wheel over a bar scrolls the area, which the bar is beside and not in. */
function passWheel(event: WheelEvent): void {
	const area = props.target

	if (!area || event.ctrlKey) {
		return
	}

	// Lines or pages, as some mice count, in pixels.
	const unit = event.deltaMode === 1 ? 30 : event.deltaMode === 2 ? area.clientHeight : 1

	event.preventDefault()
	area.scrollBy({ left: event.deltaX * unit, top: event.deltaY * unit, behavior: "instant" })
}

/** Holds a thumb: dragging it scrolls the area as far as the thumb goes along its track. */
function grab(event: PointerEvent, axis: "x" | "y"): void {
	const area = props.target
	const line = tracks[axis]

	if (event.button !== 0 || !area || !line) {
		return
	}

	event.preventDefault()
	event.stopPropagation()
	;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
	grabbed = {
		axis,
		from: axis === "y" ? event.clientY : event.clientX,
		scroll: axis === "y" ? area.scrollTop : area.scrollLeft,
		ratio: line.range / Math.max(1, line.length - line.thumb)
	}
	dragging.value = axis
}

function follow(event: PointerEvent): void {
	const area = props.target

	if (!grabbed || !area) {
		return
	}

	const moved = (grabbed.axis === "y" ? event.clientY : event.clientX) - grabbed.from

	if (grabbed.axis === "y") {
		area.scrollTop = grabbed.scroll + moved * grabbed.ratio
	} else {
		area.scrollLeft = grabbed.scroll + moved * grabbed.ratio
	}
}

function release(): void {
	grabbed = null
	dragging.value = null
}

onBeforeUnmount(() => {
	forget(props.target)
	cancelAnimationFrame(frame)
})
</script>
