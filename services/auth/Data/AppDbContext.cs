using AuthService.Entities;
using Microsoft.EntityFrameworkCore;

namespace AuthService.Data;

public class AppDbContext : DbContext
{
    public AppDbContext(DbContextOptions<AppDbContext> options) : base(options)
    {
    }

    public DbSet<User> Users => Set<User>();
    public DbSet<RefreshToken> RefreshTokens => Set<RefreshToken>();
    public DbSet<Group> Groups => Set<Group>();
    public DbSet<GroupMember> GroupMembers => Set<GroupMember>();
    public DbSet<GroupShare> GroupShares => Set<GroupShare>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        base.OnModelCreating(modelBuilder);

        modelBuilder.Entity<User>(entity =>
        {
            entity.Property(u => u.Email)
                .IsRequired()
                .HasMaxLength(254);

            entity.Property(u => u.PasswordHash)
                .IsRequired()
                .HasMaxLength(256);

            entity.Property(u => u.Role)
                .IsRequired()
                .HasMaxLength(32);

            entity.HasIndex(u => u.Email)
                .IsUnique();

            entity.Property(u => u.DisplayName).HasMaxLength(100);
            entity.Property(u => u.Sex).HasMaxLength(16);
            entity.Property(u => u.HeightCm).HasPrecision(5, 1);
            entity.Property(u => u.WeightKg).HasPrecision(5, 1);
        });

        modelBuilder.Entity<Group>(entity =>
        {
            entity.Property(g => g.Name)
                .IsRequired()
                .HasMaxLength(100);

            entity.Property(g => g.InviteCode)
                .IsRequired()
                .HasMaxLength(16);

            entity.HasIndex(g => g.InviteCode)
                .IsUnique();
        });

        modelBuilder.Entity<GroupMember>(entity =>
        {
            entity.HasKey(m => new { m.GroupId, m.UserId });

            entity.Property(m => m.Role)
                .IsRequired()
                .HasMaxLength(16);

            entity.HasOne(m => m.Group)
                .WithMany(g => g.Members)
                .HasForeignKey(m => m.GroupId)
                .OnDelete(DeleteBehavior.Cascade);

            entity.HasOne(m => m.User)
                .WithMany(u => u.GroupMemberships)
                .HasForeignKey(m => m.UserId)
                .OnDelete(DeleteBehavior.Cascade);

            entity.HasIndex(m => m.UserId);
        });

        modelBuilder.Entity<GroupShare>(entity =>
        {
            entity.Property(s => s.Kind)
                .IsRequired()
                .HasMaxLength(32);

            entity.Property(s => s.Title)
                .IsRequired()
                .HasMaxLength(200);

            entity.Property(s => s.PayloadJson)
                .IsRequired()
                .HasColumnType("jsonb");

            entity.HasOne(s => s.Group)
                .WithMany(g => g.Shares)
                .HasForeignKey(s => s.GroupId)
                .OnDelete(DeleteBehavior.Cascade);

            entity.HasOne(s => s.Author)
                .WithMany()
                .HasForeignKey(s => s.AuthorUserId)
                .OnDelete(DeleteBehavior.Cascade);

            entity.HasIndex(s => new { s.GroupId, s.CreatedAt });
        });

        modelBuilder.Entity<RefreshToken>(entity =>
        {
            entity.Property(rt => rt.TokenHash)
                .IsRequired()
                .HasMaxLength(64);

            entity.Property(rt => rt.ReplacedByTokenHash)
                .HasMaxLength(64);

            entity.HasIndex(rt => rt.TokenHash)
                .IsUnique();

            entity.HasOne(rt => rt.User)
                .WithMany(u => u.RefreshTokens)
                .HasForeignKey(rt => rt.UserId)
                .OnDelete(DeleteBehavior.Cascade);
        });
    }
}