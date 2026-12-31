// Image uploads for the blog editor. Images are shrunk here, kept in Firestore
// (blog_images/{id}) and written to public/assets/images/blog by the generator.
(function () {
  const DIR = '/assets/images/blog/';
  const cache = {}; // id -> data URL, for previews before the site is deployed
  const idOf = (src) => (String(src).match(/\/assets\/images\/blog\/([a-z0-9]+)(?:-600)?\.webp$/) || [])[1];
  const doc = (id) => firebase.firestore().collection('blog_images').doc(id);

  async function shrink(file) {
    const bmp = await createImageBitmap(file);
    let width = Math.min(1600, bmp.width), quality = 0.88, data;
    do {
      const c = document.createElement('canvas');
      c.width = width;
      c.height = Math.round(bmp.height * width / bmp.width);
      c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
      data = c.toDataURL('image/webp', quality);
      // Browsers without WebP export return PNG, which is too large. The generator converts JPEG too.
      if (!data.startsWith('data:image/webp')) data = c.toDataURL('image/jpeg', quality);
      width = Math.round(width * 0.85);
      quality -= 0.04;
    } while (data.length > 900000); // a Firestore document holds 1 MB
    return data;
  }

  async function upload(file) {
    const data = await shrink(file);
    const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(data));
    const id = [...new Uint8Array(hash)].slice(0, 8).map((b) => b.toString(16).padStart(2, '0')).join('');
    await doc(id).set({ data, createdAt: Date.now() });
    cache[id] = data;
    return DIR + id + '.webp';
  }

  // A blog image that is not on this host yet: show the copy stored in Firestore
  document.addEventListener('error', async (e) => {
    const img = e.target;
    const src = img.tagName === 'IMG' && img.getAttribute('src');
    const id = src && idOf(src);
    if (!id) return;
    e.stopPropagation();
    try {
      cache[id] = cache[id] || (await doc(id).get()).data()?.data;
      if (cache[id]) { img.dataset.zx = src; img.src = cache[id]; }
    } catch (err) { console.error(err); }
  }, true);

  // Before saving, put the file paths back in place of the preview data
  window.zxImages = {
    pack(html) {
      const t = document.createElement('template');
      t.innerHTML = html;
      t.content.querySelectorAll('img[data-zx]').forEach((i) => { i.setAttribute('src', i.dataset.zx); i.removeAttribute('data-zx'); });
      return t.innerHTML;
    },
  };

  // An "Upload image" button above the link field in both image windows
  for (const inputId of ['modal-featured-url', 'modal-image-url']) {
    const input = document.getElementById(inputId);
    if (!input) continue;
    const file = Object.assign(document.createElement('input'), { type: 'file', accept: 'image/png,image/jpeg,image/webp', hidden: true });
    const button = Object.assign(document.createElement('button'), { type: 'button', className: 'btn btn-secondary', textContent: 'Upload image' });
    button.style.marginBottom = '10px';
    button.onclick = () => file.click();
    file.onchange = async () => {
      if (!file.files[0]) return;
      button.disabled = true;
      button.textContent = 'Uploading...';
      try {
        input.type = 'text'; // a path is not a full URL
        input.value = await upload(file.files[0]);
        input.dispatchEvent(new Event('input', { bubbles: true }));
        showToast('Image uploaded', 'success');
      } catch (err) {
        console.error(err);
        showToast('Upload failed. Check the image and the Firestore rules', 'error');
      }
      button.disabled = false;
      button.textContent = 'Upload image';
      file.value = '';
    };
    input.before(button, file);
  }
})();
