import { ChangeDetectionStrategy, Component, ViewEncapsulation } from '@angular/core';

/**
 * What the CRM screens share (round 9, web-architecture 3.3): the touch head and its large title, sections, the
 * two-line rows, task checks, figures, pills, the idle block, the host's hides (crm-base.scss). One carrier, so the
 * string exists once in the build (the pattern of features/dashboard/home-styles.ts): Relaties, Opvolgen, Offertes and
 * the relation card each render `<app-mail-crm-styles hidden />` as their FIRST child and carry only their own file.
 * Encapsulation off: every rule starts with app-mail-app and carries a crm- class. Angular adds the rules while a CRM
 * screen (or a card in a chat's drawer) is on screen and removes them when the last one leaves.
 */
@Component({
  selector: 'app-mail-crm-styles',
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.None,
  template: '',
  styleUrls: ['./crm-base.scss', './mail-glass.scss'],
})
export class MailCrmStyles {}
