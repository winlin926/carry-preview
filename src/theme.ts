export const ACCENT = '#D97757'

export const PRIMARY_BUTTON = `
.primary {
  background:${ACCENT}; color:#fff; font-size:19px; font-weight:700;
  box-shadow:0 2px 6px ${ACCENT}42;
}
@media (hover:hover) {
  .primary:hover:not(:disabled) { filter:brightness(.93); }
}
.primary:active:not(:disabled) { transform:scale(.98); }
`
