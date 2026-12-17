/**
 * The point `position: fixed` counts from inside an element. It is the window's corner, unless an
 * ancestor holds fixed elements itself, as one with a `transform` or a `backdrop-filter` does: a menu
 * placed at the pointer inside such a dialog would stand off by the dialog's own place.
 */
export function fixedOrigin(host: Element | null | undefined): { readonly left: number; readonly top: number } {
	if (!host) {
		return { left: 0, top: 0 }
	}

	const probe = host.ownerDocument.createElement("span")

	probe.style.cssText = "position:fixed;top:0;left:0;width:0;height:0;visibility:hidden"
	host.append(probe)

	const { left, top } = probe.getBoundingClientRect()

	probe.remove()

	return { left, top }
}
