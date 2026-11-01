DC = docker compose

all: up

init:
	@./scripts/init.sh

up:
	@$(DC) up -d --build

down:
	@$(DC) down

# -- Caddy and the hub share WireGuard's network: they always restart together.
restart:
	@$(DC) up -d --force-recreate wireguard caddy hub

# -- After editing config/caddy/Caddyfile: the hub loads it again with the services.
reload:
	@$(DC) restart hub

logs:
	@$(DC) logs -f --tail=100

# -- Adds a user to Authelia: make user NAME=pepe [ADMIN=1]
user:
	@./scripts/add-user.sh "$(NAME)" "$(ADMIN)"

.PHONY: all init up down restart reload logs user
