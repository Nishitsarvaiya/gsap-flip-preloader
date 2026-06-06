import Preloader from './Preloader';

const initApp = async () => {
	try {
		await Promise.all([
			new Promise((resolve) => {
				if (document.readyState === 'loading') {
					document.addEventListener('DOMContentLoaded', resolve);
				} else {
					resolve();
				}
			}),
			document.fonts.ready,
		]);

		new Preloader();
	} catch (err) {
		console.error('Preloader initialisation failed!', err);
	}
};

initApp();
