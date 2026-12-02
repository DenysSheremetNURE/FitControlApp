import { DatePipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSelectModule } from '@angular/material/select';
import { MatSnackBar } from '@angular/material/snack-bar';
import { AuthService } from '../../core/auth/auth.service';
import { Profile, ProfileService, Sex } from './profile.service';

@Component({
  selector: 'app-profile',
  imports: [
    DatePipe, ReactiveFormsModule, MatCardModule, MatButtonModule, MatIconModule, MatFormFieldModule,
    MatInputModule, MatSelectModule, MatProgressSpinnerModule,
  ],
  templateUrl: './profile.component.html',
  styleUrl: './profile.component.css',
})
export class ProfileComponent implements OnInit {
  readonly auth = inject(AuthService);
  private readonly profiles = inject(ProfileService);
  private readonly snackBar = inject(MatSnackBar);
  private readonly fb = inject(FormBuilder);

  readonly profile = signal<Profile | null>(null);
  readonly loading = signal(true);
  readonly error = signal(false);
  readonly saving = signal(false);
  readonly changingPassword = signal(false);
  readonly passwordError = signal<string | null>(null);

  readonly form = this.fb.group({
    displayName: this.fb.control<string>('', Validators.maxLength(100)),
    birthDate: this.fb.control<string>(''),
    sex: this.fb.control<Sex | ''>(''),
    heightCm: this.fb.control<number | null>(null, [Validators.min(50), Validators.max(260)]),
    weightKg: this.fb.control<number | null>(null, [Validators.min(20), Validators.max(400)]),
  });

  readonly passwordForm = this.fb.nonNullable.group({
    currentPassword: ['', Validators.required],
    newPassword: ['', [Validators.required, Validators.minLength(8), Validators.maxLength(128)]],
  });

  // Body mass index, only when both height and weight are known.
  readonly bmi = computed(() => {
    const p = this.profile();
    if (!p?.heightCm || !p.weightKg) {
      return null;
    }
    const meters = p.heightCm / 100;
    return p.weightKg / (meters * meters);
  });

  ngOnInit(): void {
    this.profiles.get().subscribe({
      next: profile => {
        this.setProfile(profile);
        this.loading.set(false);
      },
      error: () => {
        this.error.set(true);
        this.loading.set(false);
      },
    });
  }

  save(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const v = this.form.getRawValue();
    this.saving.set(true);
    this.profiles.update({
      displayName: v.displayName?.trim() || null,
      birthDate: v.birthDate || null,
      sex: v.sex || null,
      heightCm: v.heightCm || null,
      weightKg: v.weightKg || null,
    }).subscribe({
      next: profile => {
        this.setProfile(profile);
        this.saving.set(false);
        this.snackBar.open('Profile saved', undefined, { duration: 2000 });
      },
      error: (err: HttpErrorResponse) => {
        this.saving.set(false);
        const errors = err.error?.errors as Record<string, string[]> | undefined;
        this.snackBar.open(errors ? Object.values(errors)[0]?.[0] : 'Could not save the profile.', 'OK', { duration: 4000 });
      },
    });
  }

  changePassword(): void {
    if (this.passwordForm.invalid) {
      this.passwordForm.markAllAsTouched();
      return;
    }
    const { currentPassword, newPassword } = this.passwordForm.getRawValue();
    this.changingPassword.set(true);
    this.passwordError.set(null);
    this.profiles.changePassword(currentPassword, newPassword).subscribe({
      next: () => {
        this.changingPassword.set(false);
        this.passwordForm.reset();
        this.snackBar.open('Password changed. Other devices were signed out.', undefined, { duration: 3000 });
      },
      error: (err: HttpErrorResponse) => {
        this.changingPassword.set(false);
        const errors = err.error?.errors as Record<string, string[]> | undefined;
        this.passwordError.set(errors ? Object.values(errors)[0]?.[0] : 'Could not change the password.');
      },
    });
  }

  private setProfile(profile: Profile): void {
    this.profile.set(profile);
    this.form.setValue({
      displayName: profile.displayName ?? '',
      birthDate: profile.birthDate ?? '',
      sex: profile.sex ?? '',
      heightCm: profile.heightCm,
      weightKg: profile.weightKg,
    });
    this.form.markAsPristine();
  }
}
