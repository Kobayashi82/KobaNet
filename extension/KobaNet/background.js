// Al pulsar el icono de la extensión, abre KobaNet en una pestaña nueva.
const URL_KOBANET = "https://kobayashi82.net/";

chrome.action.onClicked.addListener(() => {
	chrome.tabs.create({ url: URL_KOBANET });
});