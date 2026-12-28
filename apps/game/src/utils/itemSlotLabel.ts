export function formatSlotAriaLabel(name: string, quantity = 1): string {
  return quantity > 1 ? `${name} ×${quantity}` : name;
}
