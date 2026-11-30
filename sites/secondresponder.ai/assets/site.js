// Header turns to paper once you scroll off the night cover; sections rise into view.
(() => {
  document.documentElement.classList.add("js");
  const bar = document.getElementById("top-bar");
  if (bar && !bar.classList.contains("paper")) {
    const set = () => bar.classList.toggle("solid", window.scrollY > window.innerHeight * 0.6);
    set();
    addEventListener("scroll", set, { passive: true });
  }
  const items = document.querySelectorAll(".rise");
  if (!("IntersectionObserver" in window)) { items.forEach((el) => el.classList.add("in")); return; }
  const io = new IntersectionObserver((entries) => {
    for (const e of entries) if (e.isIntersecting) { e.target.classList.add("in"); io.unobserve(e.target); }
  }, { rootMargin: "0px 0px -8% 0px" });
  items.forEach((el) => io.observe(el));
})();
