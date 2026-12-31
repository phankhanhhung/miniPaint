// No third-party model requests in the isolated editor. Keep the local, classic removal tool.
export const confirm_download = async () => false;
function unavailable() {
	throw new Error('AI models unavailable in this edition');
}
export { unavailable as inpaint_canvas_ai, unavailable as get_subject_mask,
	unavailable as run_with_progress, unavailable as upscale_canvas };
