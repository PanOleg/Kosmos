"""Пробна генерація 3D-моделі з аркуша через відкриті демо (без акаунта)."""
import shutil, sys, time, traceback
from gradio_client import Client, handle_file

name = sys.argv[1]
which = sys.argv[2]
V = f"/Users/ok/PhpstormProjects/Games/Kosmos/docs/art-in/views/{name}-"
OUT = "/Users/ok/PhpstormProjects/Games/Kosmos/docs/art-in/models/"
t0 = time.time()
try:
    if which == "trellis":
        c = Client("trellis-community/TRELLIS", verbose=False)
        c.predict(api_name="/start_session")
        img = c.predict(image=handle_file(V + "front.png"), api_name="/preprocess_image")
        r = c.predict(image=handle_file(img if isinstance(img, str) else img["path"]), multiimages=[], seed=7,
                      ss_guidance_strength=7.5, ss_sampling_steps=12, slat_guidance_strength=3.0,
                      slat_sampling_steps=12, multiimage_algo="stochastic", mesh_simplify=0.95,
                      texture_size=1024, api_name="/generate_and_extract_glb")
        glb = r[2] if isinstance(r[2], str) else r[1]
    elif which == "hunyuan":
        c = Client("tencent/Hunyuan3D-2", verbose=False)
        r = c.predict(caption=None, image=handle_file(V + "front.png"), mv_image_front=None, mv_image_back=None,
                      mv_image_left=None, mv_image_right=None, steps=30, guidance_scale=5.0, seed=1234,
                      octree_resolution=256, check_box_rembg=True, num_chunks=8000, randomize_seed=False,
                      api_name="/generation_all")
        print("raw", r[:2], r[3])
        glb = r[1] if isinstance(r[1], str) else r[1]["value"] if isinstance(r[1], dict) and "value" in r[1] else r[1]
    dst = OUT + f"{name}-{which}.glb"
    shutil.copy(glb, dst)
    print("OK", which, dst, round(time.time() - t0), "с")
except Exception as e:
    print("FAIL", which, type(e).__name__, str(e)[:400])
