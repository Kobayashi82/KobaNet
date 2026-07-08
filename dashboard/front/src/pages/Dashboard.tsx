import { useEffect, useState } from 'react'
import ActionButton from '../components/ActionButton'
import { useAction } from '../hooks/useAction'
import { useStatus } from '../hooks/useStatus'

type ServiceTarget = 'pc' | 'vps'

type ServiceLink = {
	label: string
	url: string
	target: ServiceTarget
	className?: string
}

const requiredEnv = (value: string | undefined, key: string) => {
	if (!value || value.trim().length === 0) {
		console.error(`Missing required env var: ${key}`)
		return ''
	}

	return value.trim()
}

const toHttpsUrl = (domain: string | undefined, key: string, path = '') => {
	const host = requiredEnv(domain, key)
	if (!host) return ''
	return `https://${host}${path}`
}

const POWER_ENDPOINTS = {
	wake: '/api/pc/wake',
	shutdown: '/api/pc/shutdown',
	reboot: '/api/pc/reboot',
} as const

const ACCESS_LINKS: ServiceLink[] = [
	{
		label: 'Files',
		url: toHttpsUrl(import.meta.env.VITE_FILEBROWSER_PC_DOMAIN, 'VITE_FILEBROWSER_PC_DOMAIN'),
		target: 'pc',
		className: 'btn-service-access',
	},
	{
		label: 'Torrent',
		url: toHttpsUrl(import.meta.env.VITE_TORRENT_PC_DOMAIN, 'VITE_TORRENT_PC_DOMAIN'),
		target: 'pc',
		className: 'btn-service-access',
	},
]

const MULTIMEDIA_LINKS: ServiceLink[] = [
	// {
	// 	label: 'Kavita',
	// 	url: toHttpsUrl(import.meta.env.VITE_KAVITA_DOMAIN, 'VITE_KAVITA_DOMAIN'),
	// 	target: 'vps',
	// 	className: 'btn-service-services',
	// },
	{
		label: 'Navidrome',
		url: toHttpsUrl(import.meta.env.VITE_NAVIDROME_DOMAIN, 'VITE_NAVIDROME_DOMAIN'),
		target: 'vps',
		className: 'btn-service-services',
	},
	{
		label: 'Jellyfin',
		url: toHttpsUrl(import.meta.env.VITE_JELLYFIN_PC_DOMAIN, 'VITE_JELLYFIN_PC_DOMAIN'),
		target: 'pc',
		className: 'btn-service-services',
	},
]

const GAMING_LINKS: ServiceLink[] = [
	// {
	// 	label: 'Moonlight',
	// 	url: toHttpsUrl(import.meta.env.VITE_MOONLIGHT_PC_DOMAIN, 'VITE_MOONLIGHT_PC_DOMAIN'),
	// 	target: 'pc',
	// 	className: 'btn-service-gaming',
	// },
	{
		label: 'RomM',
		url: toHttpsUrl(import.meta.env.VITE_ROMM_DOMAIN, 'VITE_ROMM_DOMAIN'),
		target: 'vps',
		className: 'btn-service-gaming',
	},
]

const AI_LINKS: ServiceLink[] = [
	{
		label: 'ACE Step',
		url: toHttpsUrl(import.meta.env.VITE_ACESTEP_DOMAIN, 'VITE_ACESTEP_DOMAIN'),
		target: 'pc',
		className: 'btn-service-ai',
	},
	{
		label: 'ComfyUI',
		url: toHttpsUrl(import.meta.env.VITE_COMFYUI_DOMAIN, 'VITE_COMFYUI_DOMAIN'),
		target: 'pc',
		className: 'btn-service-ai',
	},
	{
		label: 'Open WebUI',
		url: toHttpsUrl(import.meta.env.VITE_OPENWEBUI_DOMAIN, 'VITE_OPENWEBUI_DOMAIN'),
		target: 'pc',
		className: 'btn-service-ai',
	},
]

function DashboardClock() {
	const [timestamp, setTimestamp] = useState({ date: '', time: '' })

	useEffect(() => {
		const updateTime = () => {
			const now = new Date()
			const date = now.toLocaleDateString('es-ES', {
				timeZone: 'Europe/Madrid',
				year: 'numeric',
				month: '2-digit',
				day: '2-digit',
			})
			const time = now.toLocaleTimeString('es-ES', {
				timeZone: 'Europe/Madrid',
				hour: '2-digit',
				minute: '2-digit',
				second: '2-digit',
				hour12: false,
			})
			setTimestamp({ date, time })
		}

		updateTime()
		const intervalId = setInterval(updateTime, 1000)
		return () => clearInterval(intervalId)
	}, [])

	return (
		<div className="text-right space-y-1 text-xs">
			<div className="text-accent/40 tracking-widest font-sans font-semibold">{timestamp.date}</div>
			<div className="text-accent/40 tracking-widest font-sans font-semibold">{timestamp.time}</div>
		</div>
	)
}

const SectionTitle = ({ icon, title }: { icon: string; title: string }) => (
	<div className="flex items-center gap-2 text-sm font-semibold uppercase tracking-widest text-accent/70">
		<span className="text-accent text-lg">{icon}</span>
		<span>{title}</span>
	</div>
)

const PcStatus = ({ online, loading }: { online: boolean; loading: boolean }) => {
	const tone = loading ? 'bg-yellow-500/70' : online ? 'bg-emerald-500/70 shadow-glow' : 'bg-red-800'
	const label = loading ? 'probing' : online ? 'pc online' : 'pc offline'

	return (
		<div className="inline-flex items-center gap-2 rounded-full border border-surface-border/60 bg-surface-base/50 px-3 py-1 text-[10px] uppercase tracking-[0.25em] text-accent/40">
			<span className={`h-2 w-2 rounded-full ${tone}`} aria-hidden="true" />
			<span>{label}</span>
		</div>
	)
}

const ServiceButton = ({
	label,
	url,
	disabled,
	className = '',
}: {
	label: string
	url: string
	disabled: boolean
	className?: string
}) => (
	<button
		type="button"
		onClick={(event) => {
			event.currentTarget.blur()
			window.open(url, '_blank', 'noopener,noreferrer')
		}}
		disabled={disabled || url.trim().length === 0}
		className={`btn-service disabled:opacity-30 disabled:cursor-not-allowed ${className}`}
	>
		{label}
	</button>
)

type SectionKey = 'power' | 'access' | 'multimedia' | 'gaming' | 'ai' | 'commands'

type SectionPanelProps = {
	icon: string
	title: string
	open: boolean
	onToggle: () => void
	actions?: React.ReactNode
	children: React.ReactNode
}

const SectionPanel = ({ icon, title, open, onToggle, actions, children }: SectionPanelProps) => (
	<section className="space-y-3 border-t border-surface-border/50 pt-5">
		<div className="flex items-center justify-between gap-4">
			<button
				type="button"
				onClick={onToggle}
				aria-expanded={open}
				className="flex items-center gap-2 text-sm font-semibold text-accent/70 tracking-widest uppercase transition-colors duration-200 hover:text-accent/90"
			>
				<span className="text-accent text-lg">{icon}</span>
				<span>{title}</span>
			</button>
			{actions}
		</div>
		{open && children}
	</section>
)

export default function Dashboard() {
	const { status, loading } = useStatus()
	const wake = useAction(POWER_ENDPOINTS.wake)
	const shutdown = useAction(POWER_ENDPOINTS.shutdown)
	const reboot = useAction(POWER_ENDPOINTS.reboot)
	const [sectionsOpen, setSectionsOpen] = useState<Record<SectionKey, boolean>>({
		power: false,
		access: false,
		multimedia: false,
		gaming: false,
		ai: false,
		commands: false,
	})
	const [commands, setCommands] = useState<string[]>([])
	const [cmdLoading, setCmdLoading] = useState(false)
	const [executingCmd, setExecutingCmd] = useState<string | null>(null)

	const pcOnline = status?.pc.online ?? false
	const pcReady = status !== null && !loading
	const isPcService = (target: ServiceTarget) => target === 'pc'
	const visibleSections: SectionKey[] = pcOnline
		? ['power', 'access', 'multimedia', 'gaming', 'ai', 'commands']
		: ['power', 'access', 'multimedia', 'gaming', 'ai']
	const allSectionsOpen = visibleSections.every((section) => sectionsOpen[section])

	useEffect(() => {
		if (!pcOnline && sectionsOpen.commands) {
			setSectionsOpen((previous) => ({ ...previous, commands: false }))
		}
	}, [pcOnline, sectionsOpen.commands])

	const fetchCommands = async () => {
		setCmdLoading(true)
		try {
			const res = await fetch('/api/remote/list')
			const data = await res.json()
			if (data.success) setCommands(data.commands)
		} catch (error) {
			console.error('Error fetching commands', error)
		} finally {
			setCmdLoading(false)
		}
	}

	const setSectionOpen = (section: SectionKey, open: boolean) => {
		setSectionsOpen((previous) => ({ ...previous, [section]: open }))
	}

	const toggleDashboard = () => {
		const next = !allSectionsOpen
		setSectionsOpen({
			power: next,
			access: next,
			multimedia: next,
			gaming: next,
			ai: next,
			commands: pcOnline ? next : false,
		})
	}

	const handleExecute = async (cmd: string) => {
		setExecutingCmd(cmd)
		try {
			const res = await fetch('/api/remote/command', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ name: cmd }),
			})
			const data = await res.json()
			if (!data.success) console.error('Command failed', data.message)
		} catch (error) {
			console.error('UDP Bridge Error', error)
		} finally {
			setExecutingCmd(null)
		}
	}

	return (
		<div className="min-h-screen p-8 flex flex-col gap-8 bg-[#101010] bg-gradient-to-b from-[#101010] via-[#141414] to-[#101010]">
			<header className="mb-2">
				<div className="flex items-start justify-between gap-4">
					<div className="space-y-2">
						<button
							type="button"
							onClick={toggleDashboard}
							aria-expanded={allSectionsOpen}
							className="group flex items-center gap-3 text-left"
						>
							<div className="text-3xl md:text-4xl font-black tracking-tighter uppercase glow bg-clip-text text-transparent bg-gradient-to-r from-accent to-accent/60 select-none">
								Dashboard
							</div>
						</button>
						<PcStatus online={pcOnline} loading={loading} />
					</div>
					<DashboardClock />
				</div>
				<div className="h-px bg-gradient-to-r from-accent/20 via-accent/10 to-transparent mt-6" />
			</header>

			<main className="flex flex-col gap-7">
				<SectionPanel
					icon="⚡"
					title="Power"
					open={sectionsOpen.power}
					onToggle={() => setSectionOpen('power', !sectionsOpen.power)}
				>
					<div className="flex flex-wrap gap-2">
						<ActionButton label="Wake" onClick={wake.execute} loading={wake.loading} disabled={!pcReady || pcOnline} />
						<ActionButton label="Shutdown" onClick={shutdown.execute} loading={shutdown.loading} danger disabled={!pcReady || !pcOnline} />
						<ActionButton label="Reboot" onClick={reboot.execute} loading={reboot.loading} danger disabled={!pcReady || !pcOnline} />
					</div>
				</SectionPanel>

				<SectionPanel
					icon="🗝️"
					title="Access"
					open={sectionsOpen.access}
					onToggle={() => setSectionOpen('access', !sectionsOpen.access)}
				>
					<div className="flex flex-wrap gap-2">
						{ACCESS_LINKS.map((link) => (
							<ServiceButton
								key={link.label}
								label={link.label}
								url={link.url}
								disabled={isPcService(link.target) ? !pcOnline : false}
								className={link.className}
							/>
						))}
					</div>
				</SectionPanel>

				<SectionPanel
					icon="🎬"
					title="Multimedia"
					open={sectionsOpen.multimedia}
					onToggle={() => setSectionOpen('multimedia', !sectionsOpen.multimedia)}
				>
					<div className="flex flex-wrap gap-2">
						{MULTIMEDIA_LINKS.map((link) => (
							<ServiceButton
								key={link.label}
								label={link.label}
								url={link.url}
								disabled={isPcService(link.target) ? !pcOnline : false}
								className={link.className}
							/>
						))}
					</div>
				</SectionPanel>

				<SectionPanel
					icon="🎮"
					title="Gaming"
					open={sectionsOpen.gaming}
					onToggle={() => setSectionOpen('gaming', !sectionsOpen.gaming)}
				>
					<div className="flex flex-wrap gap-2">
						{GAMING_LINKS.map((link) => (
							<ServiceButton
								key={link.label}
								label={link.label}
								url={link.url}
								disabled={isPcService(link.target) ? !pcOnline : false}
								className={link.className}
							/>
						))}
					</div>
				</SectionPanel>

				<SectionPanel
					icon="✨"
					title="AI"
					open={sectionsOpen.ai}
					onToggle={() => setSectionOpen('ai', !sectionsOpen.ai)}
				>
					<div className="flex flex-wrap gap-2">
						{AI_LINKS.map((link) => (
							<ServiceButton
								key={link.label}
								label={link.label}
								url={link.url}
								disabled={isPcService(link.target) ? !pcOnline : false}
								className={link.className}
							/>
						))}
					</div>
				</SectionPanel>

				{pcOnline && (
					<SectionPanel
						icon="📲"
						title="Commands"
						open={sectionsOpen.commands}
						onToggle={() => {
							const nextOpen = !sectionsOpen.commands
							setSectionOpen('commands', nextOpen)
							if (nextOpen && commands.length === 0) void fetchCommands()
						}}
						actions={
							sectionsOpen.commands ? (
								<button
									type="button"
									onClick={() => void fetchCommands()}
									disabled={cmdLoading}
									aria-label="refresh commands"
									title="Refresh commands"
									className="btn-refresh"
								>
									<svg
										viewBox="0 0 24 24"
										aria-hidden="true"
										className={`h-4 w-4 ${cmdLoading ? 'animate-spin' : ''}`}
										fill="none"
										stroke="currentColor"
										strokeWidth="2"
										strokeLinecap="round"
										strokeLinejoin="round"
									>
										<path d="M20 11a8 8 0 1 0-2.34 5.66" />
										<path d="M20 4v7h-7" />
									</svg>
								</button>
							) : undefined
						}
					>
						<div className="cmd-grid animate-fade-in-up">
							{commands.map((cmd) => (
								<div key={cmd} className="cmd-item group">
									<span className="cmd-name">{cmd}</span>
									<button
										type="button"
										onClick={() => void handleExecute(cmd)}
										disabled={executingCmd === cmd}
										className="cmd-run disabled:opacity-40"
										aria-label={`Run ${cmd}`}
									>
										{executingCmd === cmd ? (
											<span className="text-[9px] tracking-wider">...</span>
										) : (
											<svg
												viewBox="0 0 24 24"
												aria-hidden="true"
												className="h-3 w-3"
												fill="currentColor"
											>
												<path d="M8 5v14l11-7L8 5z" />
											</svg>
										)}
									</button>
								</div>
							))}
						</div>
					</SectionPanel>
				)}
			</main>

			<footer className="border-t border-surface-border/50 pt-6 flex items-center justify-between mt-auto">
				<div className="space-y-1">
					<span className="text-xs text-accent/40 tracking-widest font-sans block">
						Kobayashi Corp. 2026
					</span>
				</div>
				<div className="text-right text-xs text-accent/30 font-sans tracking-wider">
					Project AI • v1.0
				</div>
			</footer>
		</div>
	)
}