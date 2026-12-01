'use strict'
chrome.runtime.onMessage.addListener((msg, _from, reply) => {
	if (msg?.type !== 'copy') return
	const area = document.getElementById('t')
	area.value = msg.text
	area.select()
	document.execCommand('copy')
	reply(true)
})
