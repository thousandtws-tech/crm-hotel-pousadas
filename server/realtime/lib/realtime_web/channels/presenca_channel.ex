defmodule RealtimeWeb.PresencaChannel do
  @moduledoc """
  Presença da equipe — quem está online (recepção vê colegas ativos).

  O cliente recebe `presence_state`/`presence_diff` nativos do
  `phoenix` JS (objeto `Presence` acompanha entradas/saídas).
  """

  use Phoenix.Channel
  alias Realtime.Presence

  @impl true
  def join("presenca", _params, socket) do
    send(self(), :after_join)
    {:ok, socket}
  end

  @impl true
  def handle_info(:after_join, socket) do
    {:ok, _} =
      Presence.track(socket, socket.assigns.funcionario_id, %{
        nome: socket.assigns.nome,
        nivel: socket.assigns.nivel,
        online_at: DateTime.to_iso8601(DateTime.utc_now())
      })

    push(socket, "presence_state", Presence.list(socket))
    {:noreply, socket}
  end

  # O cliente informa a rota atual — soft-lock: a tela mostra "Fulano está
  # vendo esta reserva" e evita edição/check-in simultâneos.
  @impl true
  def handle_in("tela", %{"rota" => rota}, socket) when is_binary(rota) do
    {:ok, _} =
      Presence.update(socket, socket.assigns.funcionario_id, fn meta ->
        Map.put(meta, :tela, String.slice(rota, 0, 200))
      end)

    {:reply, :ok, socket}
  end

  def handle_in(_event, _params, socket), do: {:reply, :ok, socket}
end
