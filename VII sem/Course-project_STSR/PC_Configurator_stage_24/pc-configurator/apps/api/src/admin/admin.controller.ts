import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Patch, Post, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/auth.guard';
import { AdminGuard } from '../auth/roles.guard';
import { AdminService } from './admin.service';
import { CreateCategoryDto, ReorderCategoriesDto, UpdateCategoryDto, UpdateUserRoleDto } from './admin.dto';

@Controller('admin')
@UseGuards(JwtAuthGuard, AdminGuard)
export class AdminController {
  constructor(private readonly admin: AdminService) {}
  @Get('users') users() { return this.admin.usersList(); }
  @Patch('users/:id/role') setRole(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateUserRoleDto) { return this.admin.setUserRole(id, dto.role); }
  @Get('configurations') configurations() { return this.admin.configurationsList(); }
  @Get('categories') categories() { return this.admin.categoriesList(); }
  @Post('categories') createCategory(@Body() dto: CreateCategoryDto) { return this.admin.createCategory(dto); }
  @Patch('categories/order') reorderCategories(@Body() dto: ReorderCategoriesDto) { return this.admin.reorderCategories(dto.ids); }
  @Patch('categories/:id') updateCategory(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateCategoryDto) { return this.admin.updateCategory(id, dto); }
  @Delete('categories/:id') @HttpCode(HttpStatus.NO_CONTENT) removeCategory(@Param('id', ParseUUIDPipe) id: string) { return this.admin.removeCategory(id); }
}
