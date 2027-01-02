export function openDrawingStudioModal(ctx) {
  ctx.openModal(
    "Orbit Drawing Studio",
    "Sketch anything locally and download your PNG to share in Showcase or Feed.",
    (modal, close) => {
      const wrap = document.createElement("div");
      wrap.className = "dashboard-wrap";

      const toolbar = document.createElement("div");
      toolbar.className = "community-card-tags";
      toolbar.innerHTML = `
        <input id="draw-color" type="color" value="#5865f2" aria-label="Brush color">
        <input id="draw-size" type="range" min="1" max="32" value="5" aria-label="Brush size">
        <button id="draw-eraser" class="btn btn-secondary" type="button">Eraser</button>
        <button id="draw-clear" class="btn btn-secondary" type="button">Clear</button>
        <button id="draw-download" class="btn btn-primary" type="button">Download PNG</button>
      `;

      const canvas = document.createElement("canvas");
      canvas.width = 560;
      canvas.height = 340;
      canvas.style.width = "100%";
      canvas.style.height = "auto";
      canvas.style.borderRadius = "12px";
      canvas.style.background = "#18191c";
      canvas.style.border = "1px solid var(--line)";
      canvas.style.touchAction = "none";
      canvas.style.cursor = "crosshair";

      const c = canvas.getContext("2d");
      c.fillStyle = "#18191c";
      c.fillRect(0, 0, canvas.width, canvas.height);

      let drawing = false;
      let erasing = false;
      let lastX = 0;
      let lastY = 0;

      const getPos = e => {
        const rect = canvas.getBoundingClientRect();
        return {
          x: ((e.clientX - rect.left) / rect.width) * canvas.width,
          y: ((e.clientY - rect.top) / rect.height) * canvas.height
        };
      };

      canvas.addEventListener("pointerdown", e => {
        drawing = true;
        const pos = getPos(e);
        lastX = pos.x;
        lastY = pos.y;
        canvas.setPointerCapture?.(e.pointerId);
      });
      canvas.addEventListener("pointermove", e => {
        if (!drawing) return;
        const pos = getPos(e);
        c.strokeStyle = erasing ? "#18191c" : toolbar.querySelector("#draw-color").value;
        c.lineWidth = Number(toolbar.querySelector("#draw-size").value) || 5;
        c.lineCap = "round";
        c.lineJoin = "round";
        c.beginPath();
        c.moveTo(lastX, lastY);
        c.lineTo(pos.x, pos.y);
        c.stroke();
        lastX = pos.x;
        lastY = pos.y;
      });
      const stop = () => { drawing = false; };
      canvas.addEventListener("pointerup", stop);
      canvas.addEventListener("pointercancel", stop);

      toolbar.querySelector("#draw-eraser").addEventListener("click", e => {
        erasing = !erasing;
        e.currentTarget.classList.toggle("btn-primary", erasing);
        e.currentTarget.classList.toggle("btn-secondary", !erasing);
      });
      toolbar.querySelector("#draw-clear").addEventListener("click", () => {
        c.fillStyle = "#18191c";
        c.fillRect(0, 0, canvas.width, canvas.height);
      });
      toolbar.querySelector("#draw-download").addEventListener("click", () => {
        const link = document.createElement("a");
        link.download = `orbit-sketch-${Date.now()}.png`;
        link.href = canvas.toDataURL("image/png");
        link.click();
        ctx.toast("Sketch downloaded!", "success");
      });

      const actions = document.createElement("div");
      actions.className = "modal-actions";
      const done = document.createElement("button");
      done.type = "button";
      done.className = "btn btn-link";
      done.textContent = "Close";
      done.onclick = close;
      actions.append(done);

      wrap.append(toolbar, canvas, actions);
      modal.append(wrap);
    }
  );
}
