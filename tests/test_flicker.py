"""The same moment must give the same picture every time.

    python tests/test_flicker.py [arguments for Chrome]

It only says something about the graphics card it runs on. On Linux with two cards, NVIDIA's is chosen with
__NV_PRIME_RENDER_OFFLOAD=1 __GLX_VENDOR_LIBRARY_NAME=nvidia
__EGL_VENDOR_LIBRARY_FILENAMES=/usr/share/glvnd/egl_vendor.d/10_nvidia.json
"""
import sys

from browser import page, wait_for_game
from shots import SETUP

DRAW = '''() => {
	const { controller, gameView } = twtpb, { gl } = gameView.gfx;
	const small = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
	small.canvas.width = 480; small.canvas.height = 360;
	const light = [];
	for (let i = 0; i < 150; i++) {
		controller.draw(0);
		small.drawImage(gl.canvas, 0, 0, 480, 360);
		const { data } = small.getImageData(0, 0, 480, 360);
		let sum = 0;
		for (let j = 0; j < data.length; j += 4) sum += data[j] + data[j + 1] + data[j + 2];
		light.push(sum / data.length);
	}
	const info = gl.getExtension('WEBGL_debug_renderer_info');
	return { light, antialias: gl.getContextAttributes().antialias, card: gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER) };
}'''


def main():
    args = ['--ignore-gpu-blocklist', '--enable-gpu', *sys.argv[1:]]
    with page(viewport={'width': 1600, 'height': 1200}, args=args) as (tab, problems):
        wait_for_game(tab)
        tab.keyboard.press('Escape')
        tab.wait_for_timeout(300)
        tab.evaluate(SETUP, [0, True, 16, None])
        result = tab.evaluate(DRAW)
        light = result['light']
        usual = sorted(light)[len(light) // 2]
        bad = sum(abs(x - usual) > .1 for x in light)
        print(f"{result['card']}, antialias {result['antialias']}: {bad} of {len(light)} pictures differ")
        if bad:
            problems.append('the picture flickers')
        print('\n'.join(problems) or 'ok')
        sys.exit(bool(problems))


if __name__ == '__main__':
    main()
