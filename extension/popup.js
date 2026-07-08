  document.querySelectorAll('.chip').forEach(chip => {
    chip.addEventListener('contextmenu', e => {
      e.preventDefault();
      window.open(chip.dataset.alt, '_blank');
    });
  });
