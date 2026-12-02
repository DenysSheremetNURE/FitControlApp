import { DecimalPipe } from '@angular/common';
import { Component, inject } from '@angular/core';
import { FormControl, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MealItem } from '../meal.models';

// Result: new amount, 'delete', or undefined when cancelled.
export type EditItemDialogResult = { amount: number } | 'delete' | undefined;

@Component({
  selector: 'app-edit-item-dialog',
  imports: [DecimalPipe, ReactiveFormsModule, MatDialogModule, MatFormFieldModule, MatInputModule, MatButtonModule],
  template: `
    <h2 mat-dialog-title>{{ item.name }}</h2>
    <mat-dialog-content>
      <p class="muted">
        {{ item.nutrition.kcal | number: '1.0-0' }} kcal ·
        P {{ item.nutrition.proteinG | number: '1.0-1' }} g ·
        F {{ item.nutrition.fatG | number: '1.0-1' }} g ·
        C {{ item.nutrition.carbsG | number: '1.0-1' }} g
      </p>
      <mat-form-field appearance="outline" class="amount">
        <mat-label>Amount ({{ item.unit === 'g' ? 'g' : 'servings' }})</mat-label>
        <input matInput type="number" [formControl]="amount" min="0" />
      </mat-form-field>
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button mat-button class="delete" (click)="remove()">Delete</button>
      <button mat-button mat-dialog-close>Cancel</button>
      <button mat-flat-button (click)="save()">Save</button>
    </mat-dialog-actions>
  `,
  styles: `
    .amount { width: min(320px, 70vw); }
    .delete { margin-right: auto; color: var(--mat-sys-error); }
  `,
})
export class EditItemDialogComponent {
  readonly item = inject<MealItem>(MAT_DIALOG_DATA);
  private readonly dialogRef = inject(MatDialogRef<EditItemDialogComponent, EditItemDialogResult>);

  readonly amount = new FormControl<number>(this.item.amount, {
    nonNullable: true,
    validators: [Validators.required, Validators.min(0.01)],
  });

  save(): void {
    if (this.amount.invalid) {
      this.amount.markAsTouched();
      return;
    }
    this.dialogRef.close({ amount: this.amount.value });
  }

  remove(): void {
    this.dialogRef.close('delete');
  }
}
