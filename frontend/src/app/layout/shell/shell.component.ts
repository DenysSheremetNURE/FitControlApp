import { BreakpointObserver } from '@angular/cdk/layout';
import { Component, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatListModule } from '@angular/material/list';
import { MatMenuModule } from '@angular/material/menu';
import { MatSidenav, MatSidenavModule } from '@angular/material/sidenav';
import { MatToolbarModule } from '@angular/material/toolbar';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { map } from 'rxjs';
import { AuthService } from '../../core/auth/auth.service';

@Component({
  selector: 'app-shell',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, MatToolbarModule, MatSidenavModule, MatListModule, MatIconModule, MatButtonModule, MatMenuModule],
  templateUrl: './shell.component.html',
  styleUrl: './shell.component.css',
})
export class ShellComponent {
  readonly auth = inject(AuthService);

  readonly isMobile = toSignal(
    inject(BreakpointObserver).observe('(max-width: 800px)').pipe(map(result => result.matches)),
    { initialValue: false },
  );

  readonly navItems = [
    { path: '/', label: 'Dashboard', icon: 'dashboard', exact: true },
    { path: '/meals', label: 'Meal plan', icon: 'restaurant_menu', exact: false },
    { path: '/recipes', label: 'Recipes', icon: 'menu_book', exact: false },
    { path: '/shopping', label: 'Shopping list', icon: 'shopping_cart', exact: false },
    { path: '/analytics', label: 'Analytics', icon: 'insights', exact: false },
    { path: '/groups', label: 'Groups', icon: 'groups', exact: false },
    { path: '/settings', label: 'Food preferences', icon: 'tune', exact: false },
  ];

  onNavigate(sidenav: MatSidenav): void {
    if (this.isMobile()) {
      sidenav.close();
    }
  }
}
