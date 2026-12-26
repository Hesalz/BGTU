import { Image as ImageIcon, Minus, Pencil, Plus, Search, Trash2 } from "lucide-react";
import { getComponentIcon } from "./icons";
import { getCardPreview, getComponentImages } from "./media";
import { catalogSpecifications } from "./specifications";
import type { Category, ComponentItem } from "./types";

type CatalogCardProps = {
  item: ComponentItem;
  category?: Category;
  quantity: number;
  onDetails: () => void;
  onToggle: () => void;
  admin?: { onEdit: () => void; onDelete: () => void };
  controls?: {
    showZero: boolean;
    limit: number;
    hint: string;
    onChange: (quantity: number) => void;
  };
};

export function CatalogCard({ item, category, quantity, onDetails, onToggle, admin, controls }: CatalogCardProps) {
  const images = getComponentImages(item);
  const preview = getCardPreview(item, images);
  const Icon = getComponentIcon(item);
  const specs = catalogSpecifications(item, category?.requiredSpecifications ?? []);
  const isSelected = quantity > 0;

  return (
    <article className="component-card">
      <button
        className="component-card-visual"
        type="button"
        onClick={onDetails}
        aria-label={`Подробнее: ${item.manufacturer} ${item.model}`}
      >
        {preview ? (
          <img
            src={preview}
            alt={`${item.manufacturer} ${item.model}`}
            width="640"
            height="400"
            loading="lazy"
          />
        ) : (
          <Icon size={42} strokeWidth={1.35} />
        )}
        {images.length > 1 && (
          <span className="card-image-count">
            <ImageIcon size={12} /> {images.length}
          </span>
        )}
      </button>
      <div className="component-card-body">
        <span className="component-category">
          {category?.name ?? item.categoryEntity?.name ?? item.category}
        </span>
        <h3>
          {item.manufacturer} {item.model}
        </h3>
        {specs.length > 0 && (
          <dl className="card-specs">
            {specs.map(({ key, label, value }) => (
              <div key={key} title={`${label}: ${value}`}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        )}
        <div className={admin ? "component-card-bottom card-admin-footer" : "component-card-bottom"}>
          <div className="component-price">
            {item.price != null ? (
              <>
                <strong>
                  {Number(item.price).toLocaleString("ru-RU", {
                    maximumFractionDigits: 2,
                  })}
                </strong>
                <span>BYN</span>
              </>
            ) : (
              <span>Цена не указана</span>
            )}
          </div>
          {admin && (
            <div className="component-actions card-admin-actions">
              <button type="button" title="Редактировать" aria-label="Редактировать" onClick={admin.onEdit}>
                <Pencil size={16} />
              </button>
              <button type="button" title="Удалить" aria-label="Удалить" onClick={admin.onDelete}>
                <Trash2 size={16} />
              </button>
            </div>
          )}
          <div className="component-actions card-build-actions">
            <button
              type="button"
              title="Подробнее"
              aria-label="Подробнее"
              onClick={onDetails}
            >
              <Search size={16} />
              {admin && <span>Подробнее</span>}
            </button>
            {controls ? (
              <div className="catalog-component-quantity" aria-label={`Количество ${item.manufacturer} ${item.model}`}>
                {quantity > 0 && (
                  <button
                    type="button"
                    title="Уменьшить количество"
                    aria-label={`Уменьшить количество ${item.model}`}
                    onClick={() => controls.onChange(quantity - 1)}
                  >
                    <Minus size={15} />
                  </button>
                )}
                {(quantity > 0 || controls.showZero) && (
                  <output title={controls.hint}>{quantity}</output>
                )}
                <button
                  type="button"
                  title={controls.hint}
                  aria-label={`Увеличить количество ${item.model}`}
                  disabled={quantity >= controls.limit}
                  onClick={() => controls.onChange(quantity + 1)}
                >
                  <Plus size={15} />
                </button>
              </div>
            ) : (
              <button
                type="button"
                className={isSelected ? "component-selected" : ""}
                title={isSelected ? "Убрать из сборки" : "Добавить в сборку"}
                aria-label={isSelected ? "Убрать из сборки" : "Добавить в сборку"}
                onClick={onToggle}
              >
                {isSelected ? <Minus size={16} /> : <Plus size={16} />}
              </button>
            )}
          </div>
        </div>
      </div>
    </article>
  );
}
