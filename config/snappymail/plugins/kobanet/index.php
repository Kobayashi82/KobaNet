<?php
// KobaNet: retoques de aspecto de SnappyMail que valen para cualquier tema (style.css).
// install.sh lo copia a /var/lib/snappymail/_data_/_default_/plugins/kobanet/ y lo activa en application.ini.

class KobanetPlugin extends \RainLoop\Plugins\AbstractPlugin
{
	const
		NAME        = 'KobaNet',
		VERSION     = '1.13',   // súbela al cambiar style.css o kobanet.js: SnappyMail los guarda en caché según esta versión
		RELEASE     = '2026-11-14',
		REQUIRED    = '2.36.0',
		CATEGORY    = 'General',
		DESCRIPTION = 'Con el panel de carpetas plegado, solo los iconos (y la inicial de las carpetas propias); recuerda si lo dejaste plegado; la cuenta principal con su nombre; y los correos HTML (al leer y al escribir) sobre blanco.';

	public function Init(): void
	{
		$this->addCss('style.css');
		$this->addJs('kobanet.js');
	}
}
