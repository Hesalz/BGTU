import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from '../auth/auth.module';
import { User } from '../auth/user.entity';
import { Component } from '../components/entities/component.entity';
import { Category } from '../components/entities/category.entity';
import { Configuration } from '../configurations/configuration.entity';
import { AdminController } from './admin.controller';
import { AdminService } from './admin.service';

@Module({ imports: [TypeOrmModule.forFeature([User, Configuration, Component, Category]), AuthModule], controllers: [AdminController], providers: [AdminService] })
export class AdminModule {}
