import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import type { Contact, ContactInput } from '../../core/api/contacts-api';

/**
 * The form of one contact (the accountant, a carrier ...): the agreed surface, used by the ERP's Contacten page, the
 * mail app's Relaties, the link sheet of a chat and the new-chat picker. Built in round 7 on top of this.
 *
 * Inputs: `contact` (the one to change; null makes a new one), `prefill` (what a new one starts with: the name and
 * address of the person who wrote). Outputs: `saved` (the contact as stored), `removed` (an existing one was
 * deleted), `closed` (left without a change).
 */
@Component({
  selector: 'app-contact-sheet',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: '',
})
export class ContactSheet {
  readonly contact = input<Contact | null>(null);
  readonly prefill = input<Partial<ContactInput> | null>(null);
  readonly saved = output<Contact>();
  readonly removed = output<void>();
  readonly closed = output<void>();
}
